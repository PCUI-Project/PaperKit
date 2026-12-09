"""
PaperMage PDF-to-DocumentStructure Preprocessor for PaperKit (PCUI).

Converts any academic PDF into a structured JSON file conforming to PaperKit's
`DocumentStructure` Zod schema (`src/schemas/document.ts`), using PaperMage for
layout-aware text/box extraction and optional Semantic Scholar citation lookup.

Single paper usage:
    uv run python main.py /path/to/paper.pdf --paper-id my-paper-2025 --copy-pdf

Batch directory usage (processes every *.pdf in a folder):
    uv run python main.py /path/to/pdfs/ --copy-pdf

Optional flags:
    --use-core-recipe     Use PaperMage's full CoreRecipe (slower, downloads ML models)
                          instead of the fast PDFPlumberParser layout heuristic.
    --resolve-citations   Enrich bibliography entries via Semantic Scholar Graph API.
    --title "..."         Override extracted paper title.
    --authors "A, B"      Override extracted authors (comma-separated).
    --output-dir PATH     Output JSON directory (default: ../data/papers).
    --pdf-dir PATH        Destination PDF directory when --copy-pdf is set
                          (default: ../public/papers).
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

import pysbd
from papermage.magelib import Document
from papermage.parsers import PDFPlumberParser

DEFAULT_PAGE_WIDTH = 612.0
DEFAULT_PAGE_HEIGHT = 792.0


@dataclass
class RawRow:
    text: str
    page: int  # 0-based from PaperMage
    l: float
    t: float
    w: float
    h: float
    h_pts: float
    idx: int


@dataclass
class SectionAcc:
    id: str
    title: str
    depth: int
    parent_id: str | None
    paragraph_ids: list[str] = field(default_factory=list)
    pages: list[int] = field(default_factory=list)


# ---------------------------------------------------------------------------
# PaperMage PDF parsing
# ---------------------------------------------------------------------------

def parse_pdf(pdf_path: str, use_core_recipe: bool = False) -> Document:
    if use_core_recipe:
        from papermage.recipes import CoreRecipe  # lazy import (loads ML models)

        recipe = CoreRecipe()
        return recipe.run(pdf_path)
    parser = PDFPlumberParser()
    return parser.parse(input_pdf_path=pdf_path)


def extract_rows(doc: Document) -> list[RawRow]:
    rows: list[RawRow] = []
    for i, r in enumerate(doc.rows):
        if not r.boxes:
            continue
        b = r.boxes[0]
        text = r.text.strip()
        if not text:
            continue
        rows.append(
            RawRow(
                text=text,
                page=b.page,
                l=b.l,
                t=b.t,
                w=b.w,
                h=b.h,
                h_pts=b.h * DEFAULT_PAGE_HEIGHT,
                idx=i,
            )
        )
    return rows


# ---------------------------------------------------------------------------
# Generic layout heuristics (no paper-specific rules)
# ---------------------------------------------------------------------------

def is_page_chrome(row: RawRow) -> bool:
    t = row.text
    # Lone page numbers in top/bottom margins
    if (row.t > 0.92 or row.t < 0.05) and re.match(r"^\d{1,3}$", t):
        return True
    # Vertical arXiv margin stamps on page 0
    if row.page == 0 and (row.l > 0.90 or row.l < 0.03) and len(t) <= 6:
        return True
    return False


def extract_title(rows: list[RawRow]) -> str:
    page0 = [r for r in rows if r.page == 0 and 0.04 < r.t < 0.35 and len(r.text) >= 4]
    if not page0:
        return "Untitled Paper"
    max_h = max(r.h_pts for r in page0)
    title_rows = [r for r in page0 if r.h_pts >= max_h * 0.88]
    # Keep contiguous title lines near the first tallest line
    title_rows.sort(key=lambda r: (r.t, r.l))
    merged = [title_rows[0]]
    for r in title_rows[1:]:
        if r.t - merged[-1].t < 0.06:
            merged.append(r)
    return " ".join(r.text for r in merged).strip()


def extract_authors(rows: list[RawRow], title: str) -> list[str]:
    page0 = [r for r in rows if r.page == 0 and 0.12 < r.t < 0.45]
    candidates: list[str] = []
    for r in page0:
        t = r.text.strip()
        if not t or t in title or t.lower() == "abstract":
            continue
        if "@" in t or "university" in t.lower() or "institute" in t.lower() or "http" in t.lower():
            continue
        # Simple heuristic: 2-4 capitalized words separated by commas or "and"
        parts = re.split(r",|\band\b", t)
        for p in parts:
            name = re.sub(r"[*†‡§\d]+", "", p).strip()
            words = name.split()
            if 2 <= len(words) <= 4 and all(w[0].isupper() for w in words if w[0].isalpha()):
                if name not in candidates:
                    candidates.append(name)
        if len(candidates) >= 12:
            break
    return candidates or ["Unknown Author"]


SECTION_NUM_RE = re.compile(r"^(\d+(?:\.\d+)*)\s+([A-Z][^\n]{1,90})$")
KNOWN_UNNUMBERED = {
    "abstract",
    "introduction",
    "background",
    "related work",
    "method",
    "methods",
    "methodology",
    "approach",
    "experiments",
    "evaluation",
    "results",
    "discussion",
    "limitations",
    "conclusion",
    "conclusions",
    "acknowledgments",
    "acknowledgements",
    "references",
    "appendix",
}


def detect_section_heading(row: RawRow, median_h: float) -> tuple[str, str, int] | None:
    text = row.text.strip()
    if len(text) > 95 or text.endswith("."):
        return None
    m = SECTION_NUM_RE.match(text)
    if m and row.h_pts >= median_h * 0.95:
        num = m.group(1)
        title = m.group(2).strip()
        depth = num.count(".")
        sec_id = "s" + num.replace(".", "-")
        return sec_id, title, depth
    lower = text.lower().rstrip(":")
    if lower in KNOWN_UNNUMBERED and row.h_pts >= median_h * 0.98:
        slug = re.sub(r"[^a-z0-9]+", "-", lower).strip("-")
        return f"s-{slug}", text.rstrip(":"), 0
    return None


def group_into_paragraphs(rows: list[RawRow], median_h: float) -> tuple[str, list[SectionAcc], list[dict], list[str]]:
    segmenter = pysbd.Segmenter(language="en", clean=False)

    # Extract abstract if present
    abstract_lines: list[str] = []
    in_abstract = False
    body_start_idx = 0

    for idx, r in enumerate(rows):
        low = r.text.strip().lower()
        if low == "abstract" and r.page == 0:
            in_abstract = True
            continue
        if in_abstract:
            heading = detect_section_heading(r, median_h)
            if heading or (r.page > 0 and len(abstract_lines) > 3):
                in_abstract = False
                body_start_idx = idx
                break
            abstract_lines.append(r.text)

    abstract = re.sub(r"-\s+", "", " ".join(abstract_lines)).strip()

    sections: list[SectionAcc] = []
    paragraphs: list[dict] = []
    reference_lines: list[str] = []
    in_references = False

    current_sec = SectionAcc(id="s1", title="Body", depth=0, parent_id=None)
    sec_stack: dict[int, str] = {}
    used_sec_ids: set[str] = set()

    buf: list[RawRow] = []
    para_counter = 0

    def flush_paragraph() -> None:
        nonlocal para_counter, buf
        if not buf:
            return
        joined = re.sub(r"-\s+", "", " ".join(x.text for x in buf)).strip()
        if len(joined) < 25:
            buf = []
            return
        para_counter += 1
        pid = f"p{para_counter}"

        page = buf[0].page + 1  # 1-indexed
        min_l = min(x.l for x in buf)
        min_t = min(x.t for x in buf)
        max_r = max(x.l + x.w for x in buf)
        max_b = max(x.t + x.h for x in buf)

        sents_raw = segmenter.segment(joined)
        sentences = []
        cursor = 0
        for s in sents_raw:
            s_clean = s.strip()
            if not s_clean:
                continue
            pos = joined.find(s_clean, cursor)
            if pos == -1:
                pos = cursor
            sentences.append({
                "text": s_clean,
                "offsets": {"start": pos, "end": pos + len(s_clean)},
            })
            cursor = pos + len(s_clean)

        if not sections:
            sections.append(current_sec)

        current_sec.paragraph_ids.append(pid)
        current_sec.pages.append(page)

        paragraphs.append({
            "id": pid,
            "section_id": current_sec.id,
            "text": joined,
            "bbox": {
                "page": page,
                "x": round(min_l * DEFAULT_PAGE_WIDTH, 2),
                "y": round(min_t * DEFAULT_PAGE_HEIGHT, 2),
                "width": round((max_r - min_l) * DEFAULT_PAGE_WIDTH, 2),
                "height": round((max_b - min_t) * DEFAULT_PAGE_HEIGHT, 2),
            },
            "sentences": sentences,
        })
        buf = []

    for r in rows[body_start_idx:]:
        if is_page_chrome(r):
            continue

        heading = detect_section_heading(r, median_h)
        if heading:
            flush_paragraph()
            sec_id, sec_title, depth = heading
            if sec_title.lower() == "references":
                in_references = True
                continue
            if in_references and depth == 0 and sec_title.lower() != "appendix":
                continue
            in_references = False

            base_id = sec_id
            suffix = 2
            while sec_id in used_sec_ids:
                sec_id = f"{base_id}-{suffix}"
                suffix += 1
            used_sec_ids.add(sec_id)

            parent_id = sec_stack.get(depth - 1) if depth > 0 else None
            sec_stack[depth] = sec_id
            current_sec = SectionAcc(
                id=sec_id, title=sec_title, depth=depth, parent_id=parent_id
            )
            sections.append(current_sec)
            continue

        if in_references:
            reference_lines.append(r.text)
            continue

        # Start a new paragraph on page change, column jump, or vertical gap
        if buf:
            prev = buf[-1]
            same_page = prev.page == r.page
            same_col = abs(prev.l - r.l) < 0.15
            v_gap = r.t - (prev.t + prev.h)
            if not same_page or not same_col or v_gap > 0.015:
                flush_paragraph()

        buf.append(r)

    flush_paragraph()

    if not abstract and paragraphs:
        abstract = paragraphs[0]["text"][:600]

    return abstract, sections, paragraphs, reference_lines


# ---------------------------------------------------------------------------
# Citations, Figures, Terms, Math extraction
# ---------------------------------------------------------------------------

BRACKET_CIT_RE = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")
AUTHOR_YEAR_CIT_RE = re.compile(
    r"\(([A-Z][A-Za-z\-]+(?:\s+et\s+al\.)?(?:\s+(?:&|and)\s+[A-Z][A-Za-z\-]+)?,\s*(?:19|20)\d{2}[a-z]?)\)"
)
FIG_CAPTION_RE = re.compile(r"^(Figure|Fig\.|Table)\s+(\d+[A-Za-z]?)[:.\s]+(.+)", re.IGNORECASE)
ACRONYM_TERM_RE = re.compile(r"\b([A-Z][a-z]+(?:\s+[A-Z]?[a-z]+){1,4})\s*\(([A-Z]{2,8})\)")
INLINE_DEF_RE = re.compile(
    r"\b(?:we\s+define|defined\s+as|refers?\s+to|known\s+as|called)\s+(?:an?\s+|the\s+)?([A-Z]?[a-z][a-zA-Z0-9\-\s]{2,42})",
    re.IGNORECASE,
)
MATH_RE = re.compile(
    r"(?:[A-Za-z_]+\([^)]+\)\s*=\s*[^.;]{4,80}|[∑∏∫√αβγθλμσ≈≤≥≠∈∀∃].{3,60}|\\(?:frac|sum|prod|int|alpha|beta|theta|sigma|mathbb)\b.{2,60})"
)


def parse_bibliography(ref_lines: list[str]) -> tuple[dict[str, str], dict[tuple[str, int], str]]:
    """Parse both numbered '[1] Author. Title...' and author-year bibliography entries."""
    joined = "\n".join(ref_lines)
    numbered: dict[str, str] = {}
    author_year: dict[tuple[str, int], str] = {}

    matches = list(re.finditer(r"(?:^|\n)\[(\d+)\]\s+", joined))
    if matches:
        for i, m in enumerate(matches):
            num = m.group(1)
            start = m.end()
            end = matches[i + 1].start() if i + 1 < len(matches) else len(joined)
            entry = re.sub(r"\s+", " ", joined[start:end]).strip()
            numbered[f"[{num}]"] = entry
            _index_author_year(entry, author_year)
    else:
        # Group unnumbered bibliography lines into entries starting with "Surname, ..." or "Author Name."
        entry_buf: list[str] = []
        author_start_re = re.compile(r"^[A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+)?,\s+[A-Z]")

        def flush_entry() -> None:
            if not entry_buf:
                return
            entry = re.sub(r"\s+", " ", " ".join(entry_buf)).strip()
            if len(entry) >= 20:
                _index_author_year(entry, author_year)
            entry_buf.clear()

        for line in ref_lines:
            stripped = line.strip()
            if not stripped:
                continue
            if entry_buf and author_start_re.match(stripped):
                flush_entry()
            entry_buf.append(stripped)
        flush_entry()

    return numbered, author_year


def _index_author_year(entry: str, out: dict[tuple[str, int], str]) -> None:
    year_m = re.search(r"\b((?:19|20)\d{2})\b", entry)
    if not year_m:
        return
    year = int(year_m.group(1))
    # Extract first author's surname (handles "Vaswani, A." or "Ashish Vaswani, ...")
    first_chunk = re.split(r",|\band\b|&|\.", entry[:80])[0].strip()
    tokens = [t for t in re.findall(r"[A-Za-z][A-Za-z\-']+", first_chunk) if len(t) >= 2]
    if not tokens:
        return
    # If entry begins with "Surname, Initial", tokens[0] is surname; else last token before comma
    surname = tokens[0].lower() if "," in entry[:30] and len(tokens) == 1 else tokens[-1].lower()
    out.setdefault((surname, year), entry)
    out.setdefault((tokens[0].lower(), year), entry)


def lookup_semantic_scholar(query: str) -> dict | None:
    try:
        q = urllib.parse.quote(query[:140])
        url = (
            "https://api.semanticscholar.org/graph/v1/paper/search"
            f"?query={q}&limit=1&fields=title,authors,year,venue,abstract,paperId"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "PaperKit-Preprocessor/1.0"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        hits = payload.get("data") or []
        if not hits:
            return None
        p = hits[0]
        return {
            "title": p.get("title") or query[:80],
            "authors": [a.get("name", "") for a in (p.get("authors") or []) if a.get("name")],
            "year": p.get("year"),
            "venue": p.get("venue") or None,
            "abstract": p.get("abstract") or None,
            "semantic_scholar_id": p.get("paperId") or None,
        }
    except Exception:
        return None


def _resolve_raw_ref(
    cache_key: str,
    raw_ref: str,
    resolved_cache: dict[str, dict | None],
    resolve_s2: bool,
) -> dict | None:
    if cache_key not in resolved_cache:
        if resolve_s2:
            resolved_cache[cache_key] = lookup_semantic_scholar(raw_ref)
        if not resolved_cache.get(cache_key):
            year_m = re.search(r"\b(19|20)\d{2}\b", raw_ref)
            # Heuristic title extraction from standard ACM/ACL/APA references
            title_guess = raw_ref[:160]
            quoted = re.search(r"[\"“]([^\"”]{10,160})[\"”]", raw_ref)
            if quoted:
                title_guess = quoted.group(1).strip()
            else:
                after_year = re.search(
                    r"\b(?:19|20)\d{2}[a-z]?[.)]+\s+([^.]{10,160})\.", raw_ref
                )
                if after_year:
                    title_guess = after_year.group(1).strip()
            resolved_cache[cache_key] = {
                "title": title_guess,
                "authors": [],
                "year": int(year_m.group(0)) if year_m else None,
                "venue": None,
                "abstract": None,
                "semantic_scholar_id": None,
            }
    return resolved_cache[cache_key]


def extract_citations(
    paragraphs: list[dict],
    bib_map: dict[str, str],
    author_year_bib: dict[tuple[str, int], str],
    resolve_s2: bool = False,
) -> list[dict]:
    citations: list[dict] = []
    resolved_cache: dict[str, dict | None] = {}

    for p in paragraphs:
        text = p["text"]
        for m in BRACKET_CIT_RE.finditer(text):
            for num in [n.strip() for n in m.group(1).split(",")]:
                marker = f"[{num}]"
                resolved = (
                    _resolve_raw_ref(marker, bib_map[marker], resolved_cache, resolve_s2)
                    if marker in bib_map
                    else None
                )
                citations.append({
                    "marker": marker,
                    "paragraph_id": p["id"],
                    "offsets": {"start": m.start(), "end": m.end()},
                    "resolved": resolved,
                    "in_library": False,
                })

        for m in AUTHOR_YEAR_CIT_RE.finditer(text):
            marker = m.group(0)
            inner = m.group(1)
            resolved = None
            ay_m = re.match(r"([A-Z][A-Za-z\-]+).*?((?:19|20)\d{2})", inner)
            if ay_m:
                surname = ay_m.group(1).lower()
                year = int(ay_m.group(2))
                raw_ref = author_year_bib.get((surname, year))
                if raw_ref:
                    resolved = _resolve_raw_ref(
                        f"{surname}:{year}", raw_ref, resolved_cache, resolve_s2
                    )
                elif resolve_s2:
                    resolved = _resolve_raw_ref(
                        f"{surname}:{year}", inner, resolved_cache, True
                    )

            citations.append({
                "marker": marker,
                "paragraph_id": p["id"],
                "offsets": {"start": m.start(), "end": m.end()},
                "resolved": resolved,
                "in_library": False,
            })

    return citations


def extract_figures(paragraphs: list[dict]) -> list[dict]:
    figures: list[dict] = []
    seen: set[str] = set()
    for p in paragraphs:
        m = FIG_CAPTION_RE.match(p["text"])
        if not m:
            continue
        kind = "table" if m.group(1).lower() == "table" else "figure"
        fig_id = f"{kind}-{m.group(2)}"
        if fig_id in seen:
            continue
        seen.add(fig_id)
        ref_pat = re.compile(rf"\b(?:Figure|Fig\.|Table)\s+{re.escape(m.group(2))}\b", re.IGNORECASE)
        referenced_by = [
            other["id"]
            for other in paragraphs
            if other["id"] != p["id"] and ref_pat.search(other["text"])
        ]
        figures.append({
            "id": fig_id,
            "type": kind,
            "caption": p["text"][:300],
            "bbox": p["bbox"],
            "referenced_by": referenced_by,
        })
    return figures


def extract_terms(paragraphs: list[dict]) -> list[dict]:
    terms: list[dict] = []
    seen: set[str] = set()
    for p in paragraphs:
        for m in ACRONYM_TERM_RE.finditer(p["text"]):
            full, abbr = m.group(1).strip(), m.group(2).strip()
            key = abbr.lower()
            if key in seen:
                continue
            seen.add(key)
            sent = next(
                (s["text"] for s in p["sentences"] if abbr in s["text"]),
                p["text"][:220],
            )
            terms.append({
                "term": f"{full} ({abbr})",
                "definition": sent.strip(),
                "paragraph_id": p["id"],
                "offsets": {"start": m.start(), "end": m.end()},
            })
            if len(terms) >= 25:
                return terms

        for m in INLINE_DEF_RE.finditer(p["text"]):
            candidate = re.split(
                r"[,.;:(]|\s+(?:as|to|is|are|that|which|where|by)\b",
                m.group(1),
                flags=re.IGNORECASE,
            )[0].strip()
            words = candidate.split()
            if not (1 <= len(words) <= 5) or len(candidate) < 4:
                continue
            key = candidate.lower()
            if key in seen:
                continue
            seen.add(key)
            sent = next(
                (s["text"] for s in p["sentences"] if candidate.lower() in s["text"].lower()),
                p["text"][:240],
            )
            terms.append({
                "term": candidate,
                "definition": sent.strip(),
                "paragraph_id": p["id"],
                "offsets": {"start": m.start(1), "end": m.start(1) + len(candidate)},
            })
            if len(terms) >= 25:
                return terms
    return terms


def extract_math(paragraphs: list[dict], doc: Document | None = None) -> list[dict]:
    math_items: list[dict] = []
    seen_texts: set[str] = set()

    # Prefer PaperMage's native `equations` layer when CoreRecipe populated it
    if doc is not None and hasattr(doc, "equations") and doc.equations:
        for eq in doc.equations:
            raw = (eq.text or "").strip()
            if not raw or raw in seen_texts:
                continue
            seen_texts.add(raw)
            if eq.boxes:
                b = eq.boxes[0]
                page = b.page + 1
                bbox = {
                    "page": page,
                    "x": round(b.l * DEFAULT_PAGE_WIDTH, 2),
                    "y": round(b.t * DEFAULT_PAGE_HEIGHT, 2),
                    "width": round(b.w * DEFAULT_PAGE_WIDTH, 2),
                    "height": round(b.h * DEFAULT_PAGE_HEIGHT, 2),
                }
                para = next(
                    (p for p in paragraphs if p["bbox"]["page"] == page),
                    paragraphs[0] if paragraphs else None,
                )
                math_items.append({
                    "id": f"eq-{len(math_items) + 1}",
                    "latex": raw[:180],
                    "paragraph_id": para["id"] if para else "p1",
                    "bbox": bbox,
                })
                if len(math_items) >= 30:
                    return math_items

    for p in paragraphs:
        m = MATH_RE.search(p["text"])
        if m:
            expr = m.group(0).strip()
            if expr in seen_texts:
                continue
            seen_texts.add(expr)
            math_items.append({
                "id": f"eq-{len(math_items) + 1}",
                "latex": expr,
                "paragraph_id": p["id"],
                "bbox": p["bbox"],
            })
            if len(math_items) >= 30:
                break
    return math_items


# ---------------------------------------------------------------------------
# Main pipeline
# ---------------------------------------------------------------------------

def slugify_paper_id(pdf_path: Path) -> str:
    return re.sub(r"[^a-z0-9]+", "-", pdf_path.stem.lower()).strip("-")


def process_single_pdf(
    pdf_path: Path,
    paper_id: str,
    output_dir: Path,
    pdf_dir: Path | None,
    use_core_recipe: bool,
    resolve_citations: bool,
    title_override: str | None,
    authors_override: list[str] | None,
) -> Path:
    print(f"[PaperMage] Parsing {pdf_path.name} -> id='{paper_id}' ...")
    doc = parse_pdf(str(pdf_path), use_core_recipe=use_core_recipe)
    rows = extract_rows(doc)
    if not rows:
        raise RuntimeError(f"No readable text rows extracted from {pdf_path}")

    heights = sorted(r.h_pts for r in rows if r.h_pts > 4)
    median_h = heights[len(heights) // 2] if heights else 10.0

    title = title_override or extract_title(rows)
    authors = authors_override or extract_authors(rows, title)
    abstract, section_accs, paragraphs, ref_lines = group_into_paragraphs(rows, median_h)

    sections = []
    for s in section_accs:
        if not s.paragraph_ids:
            continue
        sections.append({
            "id": s.id,
            "title": s.title,
            "depth": s.depth,
            "parent_id": s.parent_id,
            "paragraph_ids": s.paragraph_ids,
            "page_range": {
                "start": min(s.pages) if s.pages else 1,
                "end": max(s.pages) if s.pages else 1,
            },
        })

    bib_map, author_year_bib = parse_bibliography(ref_lines)
    citations = extract_citations(
        paragraphs, bib_map, author_year_bib, resolve_s2=resolve_citations
    )
    figures = extract_figures(paragraphs)
    terms = extract_terms(paragraphs)
    math_items = extract_math(paragraphs, doc=doc)

    structure = {
        "paper_id": paper_id,
        "title": title,
        "authors": authors,
        "abstract": abstract,
        "sections": sections,
        "paragraphs": paragraphs,
        "citations": citations,
        "figures": figures,
        "terms": terms,
        "math": math_items,
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    out_json = output_dir / f"{paper_id}.json"
    out_json.write_text(json.dumps(structure, indent=2, ensure_ascii=False), encoding="utf-8")

    if pdf_dir is not None:
        pdf_dir.mkdir(parents=True, exist_ok=True)
        dest_pdf = pdf_dir / f"{paper_id}.pdf"
        if pdf_path.resolve() != dest_pdf.resolve():
            shutil.copy2(pdf_path, dest_pdf)

    print(
        f"  ✓ Wrote {out_json} "
        f"({len(sections)} sections, {len(paragraphs)} paragraphs, "
        f"{len(citations)} citations, {len(figures)} figures/tables, {len(terms)} terms)"
    )
    return out_json


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Preprocess academic PDFs with PaperMage for PaperKit."
    )
    parser.add_argument(
        "input",
        type=Path,
        help="Path to a single PDF file or a directory of PDF files.",
    )
    parser.add_argument(
        "--paper-id",
        type=str,
        default=None,
        help="Explicit paper_id (only for single-PDF input; defaults to slugified filename).",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("../data/papers"),
        help="Directory to write DocumentStructure JSON files (default: ../data/papers).",
    )
    parser.add_argument(
        "--copy-pdf",
        action="store_true",
        help="Also copy the source PDF into --pdf-dir as <paper_id>.pdf.",
    )
    parser.add_argument(
        "--pdf-dir",
        type=Path,
        default=Path("../public/papers"),
        help="Destination directory for copied PDFs (default: ../public/papers).",
    )
    parser.add_argument(
        "--use-core-recipe",
        action="store_true",
        help="Use PaperMage CoreRecipe (full ML layout pipeline) instead of PDFPlumberParser.",
    )
    parser.add_argument(
        "--resolve-citations",
        action="store_true",
        help="Query Semantic Scholar Graph API to enrich bibliography entries.",
    )
    parser.add_argument("--title", type=str, default=None, help="Override title.")
    parser.add_argument(
        "--authors",
        type=str,
        default=None,
        help="Override authors (comma-separated).",
    )

    args = parser.parse_args()
    target: Path = args.input

    if not target.exists():
        raise SystemExit(f"Input path does not exist: {target}")

    pdf_dir = args.pdf_dir if args.copy_pdf else None
    authors_override = (
        [a.strip() for a in args.authors.split(",") if a.strip()]
        if args.authors
        else None
    )

    if target.is_dir():
        pdfs = sorted(target.glob("*.pdf"))
        if not pdfs:
            raise SystemExit(f"No PDF files found in directory: {target}")
        for pdf in pdfs:
            process_single_pdf(
                pdf_path=pdf,
                paper_id=slugify_paper_id(pdf),
                output_dir=args.output_dir,
                pdf_dir=pdf_dir,
                use_core_recipe=args.use_core_recipe,
                resolve_citations=args.resolve_citations,
                title_override=None,
                authors_override=None,
            )
    else:
        pid = args.paper_id or slugify_paper_id(target)
        process_single_pdf(
            pdf_path=target,
            paper_id=pid,
            output_dir=args.output_dir,
            pdf_dir=pdf_dir,
            use_core_recipe=args.use_core_recipe,
            resolve_citations=args.resolve_citations,
            title_override=args.title,
            authors_override=authors_override,
        )

    print("\nDone! Start or refresh PaperKit (`npm run dev`) — papers are loaded automatically.")


if __name__ == "__main__":
    main()
