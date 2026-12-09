# PaperKit

This is the system code for **PaperKit**, an academic reading environment implementing **Proposal-Commit UI (PCUI)** from the IUI '27 paper:

> **Propose Before Commit: An Interaction Model for User-Governed Generative Interfaces**
> Chunxu Yang and Edith Law (University of Waterloo)
> *Proceedings of the 32nd International Conference on Intelligent User Interfaces (IUI '27)*, Helsinki, Finland.
> DOI: [10.1145/3817122.3872894](https://doi.org/10.1145/3817122.3872894)

---

## Quick Start

### 1. Setup & Environment Check

```bash
make setup
```

Edit `.env.local` to configure `LLM_PROVIDER` (`openai` | `deepseek` | `anthropic` | `gemini`) and your API key (provider defaults live in `src/config/llm.config.ts`). Then verify your environment and live LLM connectivity:

```bash
make doctor
make verify-llm
```

### 2. Preprocess & Manage Papers (PaperMage)

This repository does not bundle any papers. Use PaperMage to parse your own PDFs into `data/papers/<paper_id>.json` and copy them into `public/papers/<paper_id>.pdf` (PaperKit discovers them automatically on startup):

```bash
# Single PDF
make preprocess PDF=/path/to/paper.pdf PAPER_ID=my-paper

# With Semantic Scholar citation enrichment
make preprocess-rich PDF=/path/to/paper.pdf PAPER_ID=my-paper

# Batch process an entire directory of PDFs
make preprocess PDF=/path/to/pdfs/

# Inspect and validate your local paper library
make papers-list
make papers-validate
```

Optional PaperMage flags can be passed via `FLAGS` (e.g., `FLAGS="--use-core-recipe"` or `FLAGS="--title 'Custom Title'"`).

### 3. Run or Deploy

```bash
# Start development server (http://localhost:3000)
make dev

# Custom port
make dev PORT=8080

# Foreground production build & launch
make deploy

# Background production deployment with PID & log management
make deploy-bg PORT=3000
make logs
make stop
```

### 4. Study Telemetry & Workspace Maintenance

```bash
# View SQLite counts (documents, active/removed widgets, decisions, average PAL)
make db-stats

# Export full telemetry JSON for analysis
make export-logs OUT=exports/study-session.json

# Reset widgets & decision logs between participants (keeps parsed papers)
make reset-workspace

# Full CI verification (TypeScript + Python syntax + ESLint + production build)
make verify
```

---

## Makefile Command Reference

Run `make help` at any time to list all targets:

| Category | Command | Description |
| :--- | :--- | :--- |
| **Setup** | `make setup` | Install Node.js & PaperMage Python dependencies and create `.env.local` |
| | `make doctor` | Check Node, Python/uv, `.env.local`, local papers, and SQLite status |
| | `make verify-llm` | Send a live structured-output test request to the configured LLM |
| **Papers** | `make preprocess PDF=...` | Parse a PDF or directory via PaperMage and copy PDFs to `public/papers/` |
| | `make preprocess-rich PDF=...` | Same as `preprocess` with Semantic Scholar citation enrichment |
| | `make papers-list` | List all preprocessed papers and verify matching PDFs |
| | `make papers-validate` | Validate all `data/papers/*.json` files against `DocumentStructure` |
| | `make papers-remove PAPER_ID=...` | Remove a single paper's JSON, PDF, and SQLite rows |
| | `make papers-clear` | Remove all user papers from `data/papers/` and `public/papers/` |
| **Run / Deploy** | `make dev [PORT=3000]` | Start Next.js development server |
| | `make build` / `make start` | Build production bundle / start production server |
| | `make deploy [PORT=3000]` | Install, type-check, build, and start production server |
| | `make deploy-bg` / `make stop` / `make logs` | Manage background production server process and logs |
| **Telemetry** | `make db-stats` | Summarize documents, widgets, decisions, and average PAL in SQLite |
| | `make export-logs [OUT=...]` | Export full telemetry JSON directly from SQLite |
| | `make reset-workspace` | Clear widgets & decision logs while keeping papers |
| | `make reset-db` | Delete `paperkit.db*` completely |
| **QA / Clean** | `make check` / `make lint` / `make verify` | Run TypeScript + Python checks, ESLint, and full production build |
| | `make clean` | Stop server and remove `.next`, caches, logs, and local DB |

---

## Citation

```bibtex
@inproceedings{yang2027propose,
  author    = {Yang, Chunxu and Law, Edith},
  title     = {Propose Before Commit: An Interaction Model for User-Governed Generative Interfaces},
  booktitle = {Proceedings of the 32nd International Conference on Intelligent User Interfaces (IUI '27)},
  year      = {2027},
  address   = {Helsinki, Finland},
  publisher = {ACM},
  doi       = {10.1145/3817122.3872894}
}
```
