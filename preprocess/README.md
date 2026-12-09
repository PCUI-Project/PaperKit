# PaperKit PDF Preprocessor (PaperMage)

Converts any academic PDF into a `DocumentStructure` JSON file (`src/schemas/document.ts`) for PaperKit using [PaperMage](https://github.com/allenai/papermage).

## Setup

Requires Python 3.11+ and [`uv`](https://docs.astral.sh/uv/) (or `pip`).

```bash
cd preprocess
uv sync
```

## Usage

### Preprocess a single PDF

```bash
uv run python main.py /path/to/paper.pdf --paper-id my-paper-2025 --copy-pdf
```

This writes:
- `../data/papers/my-paper-2025.json` (structured sections, paragraphs with PDF bounding boxes, sentences, citations, figures/tables, terms, math)
- `../public/papers/my-paper-2025.pdf` (copied PDF for react-pdf rendering)

### Preprocess an entire folder of PDFs

```bash
uv run python main.py /path/to/pdf-folder/ --copy-pdf
```

### Optional flags

- `--use-core-recipe` — Run PaperMage's full ML `CoreRecipe` (downloads layout/vision models on first run).
- `--resolve-citations` — Enrich bibliography entries via the Semantic Scholar Graph API.
- `--title "Custom Title"` / `--authors "Alice Smith, Bob Lee"` — Override auto-extracted metadata.

After preprocessing, start or refresh PaperKit (`npm run dev`) — papers in `data/papers/` are discovered and loaded automatically.
