.DEFAULT_GOAL := help

.PHONY: help setup install install-preprocess env doctor verify-llm \
        preprocess preprocess-rich papers-list papers-validate papers-remove papers-clear \
        dev build start deploy deploy-bg stop logs \
        db-stats export-logs reset-workspace reset-db \
        check lint verify clean

PORT ?= 3000
PDF ?=
PAPER_ID ?=
FLAGS ?=
OUT ?= exports/paperkit-export.json
PID_FILE := .paperkit.pid
LOG_FILE := paperkit.log

##@ General
help: ## Show all available make targets grouped by category
	@awk 'BEGIN {FS = ":.*##"; printf "\nPaperKit Makefile Commands:\n"} \
	  /^[a-zA-Z0-9_-]+:.*?##/ { printf "  \033[36mmake %-20s\033[0m %s\n", $$1, $$2 } \
	  /^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) } ' $(MAKEFILE_LIST)
	@echo ""

##@ Setup & Environment
setup: install install-preprocess env ## Install Node.js & Python dependencies and bootstrap .env.local

install: ## Install Node.js dependencies
	npm install

install-preprocess: ## Install Python PaperMage preprocessor environment via uv
	cd preprocess && uv sync

env: ## Copy .env.example to .env.local if missing
	@if [ ! -f .env.local ]; then \
		cp .env.example .env.local; \
		echo "Created .env.local — set LLM_PROVIDER and your API key."; \
	else \
		echo ".env.local already exists."; \
	fi

doctor: ## Run preflight checks on Node, Python/uv, LLM config, papers, and SQLite
	@echo "=== PaperKit Environment Diagnostics ==="
	@printf "Node.js:      "; node -v 2>/dev/null || echo "MISSING (install Node.js 20+)"
	@printf "npm:          "; npm -v 2>/dev/null || echo "MISSING"
	@printf "Python 3:     "; python3 --version 2>/dev/null || echo "MISSING (needed for PaperMage)"
	@printf "uv:           "; uv --version 2>/dev/null || echo "MISSING (install https://docs.astral.sh/uv/)"
	@printf "sqlite3:      "; sqlite3 --version 2>/dev/null | awk '{print $$1}' || echo "not installed (optional)"
	@if [ -f .env.local ]; then \
		PROV=$$(grep -E '^LLM_PROVIDER=' .env.local | cut -d= -f2- | tr -d '[:space:]'); \
		echo ".env.local:   present (LLM_PROVIDER=$${PROV:-unset})"; \
	else \
		echo ".env.local:   MISSING (run 'make env')"; \
	fi
	@JSON_COUNT=$$(find data/papers -maxdepth 1 -name '*.json' 2>/dev/null | wc -l | tr -d ' '); \
	PDF_COUNT=$$(find public/papers -maxdepth 1 -name '*.pdf' 2>/dev/null | wc -l | tr -d ' '); \
	echo "Papers:       $${JSON_COUNT} JSON(s) in data/papers/, $${PDF_COUNT} PDF(s) in public/papers/"
	@if [ -f paperkit.db ]; then echo "SQLite DB:    paperkit.db present"; else echo "SQLite DB:    not initialized yet (created on first run)"; fi

verify-llm: ## Test live connectivity & structured output against configured LLM
	@if [ ! -f .env.local ]; then echo "Missing .env.local. Run 'make env' first."; exit 1; fi
	@npx tsx --env-file=.env.local -e ' \
		import { z } from "zod"; \
		import { generateStructured, getActiveProvider, getActiveModelId, isLLMConfigured } from "./src/lib/model"; \
		if (!isLLMConfigured()) { console.error("LLM not configured in .env.local"); process.exit(1); } \
		const provider = getActiveProvider(); const model = getActiveModelId(provider); \
		console.log("Testing", provider, "/", model, "..."); \
		generateStructured({ \
			schema: z.object({ ok: z.boolean(), provider: z.string() }), \
			system: "Respond with JSON.", \
			prompt: "Return ok=true and provider=\"" + provider + "\".", \
			schemaHint: "{ \"ok\": true, \"provider\": \"" + provider + "\" }", \
			maxRetries: 1, \
		}).then((r) => { console.log("PASS:", r); }).catch((e) => { console.error("FAIL:", e.message); process.exit(1); }); \
	'

##@ Paper Library (PaperMage)
preprocess: ## Preprocess a PDF or directory with PaperMage (PDF=/path/to/paper.pdf [PAPER_ID=id] [FLAGS=...])
	@if [ -z "$(PDF)" ]; then \
		echo "Usage: make preprocess PDF=/path/to/paper.pdf [PAPER_ID=my-paper] [FLAGS='--use-core-recipe']"; \
		exit 1; \
	fi
	@cd preprocess && uv run python main.py "$(abspath $(PDF))" $(if $(PAPER_ID),--paper-id "$(PAPER_ID)",) --copy-pdf $(FLAGS)

preprocess-rich: ## Preprocess with Semantic Scholar citation enrichment (PDF=/path/to/paper.pdf [PAPER_ID=id])
	@$(MAKE) preprocess PDF="$(PDF)" PAPER_ID="$(PAPER_ID)" FLAGS="--resolve-citations $(FLAGS)"

papers-list: ## List all preprocessed papers in data/papers/ and check matching PDFs
	@node -e ' \
		const fs = require("fs"); const path = require("path"); \
		const dir = "data/papers"; \
		const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort() : []; \
		if (files.length === 0) { console.log("No papers in data/papers/. Run: make preprocess PDF=/path/to/paper.pdf"); process.exit(0); } \
		for (const f of files) { \
			const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); \
			const hasPdf = fs.existsSync(path.join("public/papers", d.paper_id + ".pdf")); \
			console.log(`- ${d.paper_id} | "${d.title}" | ${d.sections.length} sec, ${d.paragraphs.length} para, ${d.citations.length} cit | PDF: ${hasPdf ? "OK" : "MISSING"}`); \
		} \
	'

papers-validate: ## Validate all data/papers/*.json files against DocumentStructure Zod schema
	@npx tsx -e ' \
		import fs from "fs"; import path from "path"; \
		import { DocumentStructure } from "./src/schemas/document"; \
		import { resolvePdfUrl } from "./src/config/papers.config"; \
		const dir = "data/papers"; \
		const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort() : []; \
		if (files.length === 0) { console.log("No JSON files to validate in data/papers/."); process.exit(0); } \
		let failed = 0; \
		for (const f of files) { \
			const raw = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); \
			const res = DocumentStructure.safeParse(raw); \
			if (!res.success) { console.error("INVALID:", f, res.error.issues[0]); failed++; continue; } \
			const pdfPath = path.join("public", resolvePdfUrl(res.data.paper_id)); \
			if (!fs.existsSync(pdfPath)) { console.warn("WARN: missing PDF for", res.data.paper_id, "at", pdfPath); } \
			else { console.log("VALID:", res.data.paper_id, "-", res.data.title); } \
		} \
		if (failed > 0) process.exit(1); \
	'

papers-remove: ## Remove a specific paper by ID (PAPER_ID=my-paper)
	@if [ -z "$(PAPER_ID)" ]; then echo "Usage: make papers-remove PAPER_ID=my-paper"; exit 1; fi
	@rm -f "data/papers/$(PAPER_ID).json" "public/papers/$(PAPER_ID).pdf"
	@if [ -f paperkit.db ] && command -v sqlite3 >/dev/null 2>&1; then \
		sqlite3 paperkit.db "DELETE FROM widgets WHERE paper_id='$(PAPER_ID)'; DELETE FROM documents WHERE id='$(PAPER_ID)';"; \
	fi
	@echo "Removed paper '$(PAPER_ID)'."

papers-clear: ## Remove all user papers from data/papers/ and public/papers/
	@rm -f data/papers/*.json public/papers/*.pdf
	@echo "Cleared all user papers."

##@ Development & Deployment
dev: ## Start Next.js development server (PORT=3000)
	npm run dev -- --port $(PORT)

build: ## Build production Next.js bundle
	npm run build

start: ## Start production server in foreground (PORT=3000)
	npm run start -- --port $(PORT)

deploy: install check build start ## Install, type-check, build, and start production server (PORT=3000)

deploy-bg: build ## Build and launch production server in background (writes .paperkit.pid & paperkit.log)
	@if [ -f $(PID_FILE) ] && kill -0 $$(cat $(PID_FILE)) 2>/dev/null; then \
		echo "Server already running (PID $$(cat $(PID_FILE))). Run 'make stop' first."; exit 1; \
	fi
	@nohup npm run start -- --port $(PORT) > $(LOG_FILE) 2>&1 & echo $$! > $(PID_FILE)
	@echo "PaperKit production server started on http://localhost:$(PORT) (PID $$(cat $(PID_FILE)), logs: $(LOG_FILE))"

stop: ## Stop background production server started with 'make deploy-bg'
	@if [ -f $(PID_FILE) ]; then \
		PID=$$(cat $(PID_FILE)); \
		kill $$PID 2>/dev/null && echo "Stopped PaperKit (PID $$PID)." || echo "Process $$PID not running."; \
		rm -f $(PID_FILE); \
	else \
		echo "No PID file ($(PID_FILE)) found."; \
	fi

logs: ## Tail background server logs
	@tail -f $(LOG_FILE)

##@ Research Data & Telemetry
db-stats: ## Print summary statistics from paperkit.db (papers, widgets, decisions, PAL)
	@if [ ! -f paperkit.db ]; then echo "paperkit.db does not exist yet."; exit 0; fi
	@npx tsx -e ' \
		import Database from "better-sqlite3"; \
		const db = new Database("paperkit.db", { readonly: true }); \
		const docs = db.prepare("SELECT count(*) as n FROM documents").get() as any; \
		const widgets = db.prepare("SELECT status, count(*) as n FROM widgets GROUP BY status").all(); \
		const decisions = db.prepare("SELECT decision, intent_source, count(*) as n, round(avg(proposal_acceptance_latency), 2) as avg_pal_s FROM decisions GROUP BY decision, intent_source").all(); \
		console.log("Documents:", docs.n); \
		console.log("Widgets:", widgets.length ? widgets : "none"); \
		console.log("Decisions:", decisions.length ? decisions : "none"); \
	'

export-logs: ## Export SQLite widgets, decisions, and preferences to JSON (OUT=exports/paperkit-export.json)
	@mkdir -p "$(dir $(OUT))"
	@npx tsx -e ' \
		import fs from "fs"; \
		import { exportData } from "./src/app/actions/exportData"; \
		exportData().then((data) => { \
			fs.writeFileSync("$(OUT)", JSON.stringify(data, null, 2)); \
			console.log("Exported telemetry to $(OUT) (" + data.decisions.length + " decisions, " + data.widgets.length + " widgets)."); \
		}); \
	'

reset-workspace: ## Clear widgets & decision logs while keeping papers (useful between study participants)
	@if [ -f paperkit.db ]; then \
		npx tsx -e 'import Database from "better-sqlite3"; const db = new Database("paperkit.db"); db.exec("DELETE FROM widgets; DELETE FROM decisions; DELETE FROM widget_events; UPDATE preferences SET acceptance_rate=0.5, average_pal=5, average_refinements=0, proactive_tolerance=0.5, low_threshold=0.35, high_threshold=0.7;"); console.log("Workspace & decision logs reset.");'; \
	else \
		echo "No paperkit.db found."; \
	fi

reset-db: ## Delete local SQLite database files completely
	rm -f paperkit.db paperkit.db-shm paperkit.db-wal

##@ Quality Assurance & Cleanup
check: ## Run TypeScript type check and Python preprocessor syntax check
	npx tsc --noEmit
	python3 -m py_compile preprocess/main.py

lint: ## Run ESLint
	npm run lint

verify: check lint build ## Run full CI verification (typecheck + Python check + lint + production build)

clean: stop reset-db ## Stop server and remove build artifacts, caches, logs, and local DB
	rm -rf .next tsconfig.tsbuildinfo preprocess/__pycache__ $(LOG_FILE)
