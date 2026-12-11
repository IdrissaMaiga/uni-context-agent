# RAG assistant: code

pnpm workspace for the assistant described in `docs/architecture.md` (Section 12 gives the layout).
Requires Node.js 24 and pnpm 12 (`corepack enable`).

```
apps/
  web/         Next.js 16 application (App Router): login and registration, sessions with refresh-token
               rotation, CSRF check, route protection in proxy.ts; the chat page with its sources panel
               of the cited sources and POST /api/chat, which streams the answer as server-sent events; the
               profile page with the Neptun link and the password change; the admin area (sources with
               their deletion, discovery, tags, jobs, history, ratings, accounts);
               the public API and MCP endpoint; GET /api/health; create-user script for administrators
  worker/      ingestion worker: the job loop with the guide pass and the discovery queue, and the
               command line (register-snapshot, build, embed, fetch, retry, cleanup, guides, discover,
               activate, run)
packages/
  shared/      block model, text normalisation, configuration loader, URL guard, chunking and filter contracts
  models/      model adapters: OpenRouter (routing policy) or a local OpenAI-compatible server; OCR,
               embeddings (prefixes, batches, retries) with a content-addressed vector cache, reranking,
               the generator, and the guard that refuses a request carrying a Neptun credential
  ingestion/   parsers (PDF, HTML, DOCX, XLSX, text), the block dump, the pinned XLM-R tokeniser, the
               chunkers, the snapshot connector, the pipeline stages and job table, the fetcher with
               listing discovery, source guides and source discovery
  db/          Prisma 7 schema, migrations (relational and raw SQL vector tables), seed, createDb(),
               dense search over pgvector with the filters in SQL, chunk reader for context assembly
  retrieval/   BM25: tokenisation, Snowball stemming, inverted index builder, filtered search, index files;
               reciprocal rank fusion, reranking hook, the retrieval function, the evidence gate, context
               assembly with the language preference, question language detection
  generation/  grounded prompt, tool loop (AI SDK ToolLoopAgent), citations, post-check and not-found
               answer, follow-up rewrite, the current term of a question about this semester,
               cross-lingual translation, conversation synopsis, the answer stream at sentence
               granularity as server-sent events
  neptun/      NeptunPort, the six read-only tools and their result schemas, the deadline rule, the
               in-process link store, the live adapter over the student web, and the simulator of the tests
  profile/     the profile modules (Neptun active, others planned), the session profile context with
               its facts and times to live, and the profile block of the prompt
  eval/        question set and ground-truth spans, hit rule, Recall@k, MRR@10, nDCG@10, Recall@budget,
               harness, paired cluster bootstrap, sign test, decision rule, run manifest, reports,
               threshold calibration and refusal check, latency session, build sizes, descriptive
               measures, tool-choice score, composition check, the split draw and the conversion of the
               question drafts; the storage acceptance test (docs/storage-test.md)
docs/          design note, decision log, evaluation design, source inventory, question set,
               Neptun and model-check records, the storage acceptance test, the audits and the test map
deploy/        Compose project of the KVM8 (database, web application, worker), the proxy override and
               site block, server scripts (deploy/README.md)
tools/         tunnel.ps1 (SSH forwards to the database and the web application), deploy-web.ps1,
               sync-files.ps1 (the data volume); Python: model_check.py and generator_check.py (the
               model checks), collect_subjects.py, select_subjects.py, freeze_snapshot.py and
               check_snapshot.py (the frozen snapshot), check_questions.py
corpus/        the snapshot documents (local only, not in git)
.env           configuration (local only, not in git)
```

## Commands

```bash
pnpm install
pnpm test          # Vitest, all packages (RAG_DB_TESTS=1 adds the read-only dense-search checks)
pnpm typecheck     # tsc in every package
pnpm audit         # no known vulnerabilities (see the overrides in pnpm-workspace.yaml)
pnpm --filter @rag/ingestion dump <out.jsonl> <file> [file...]
pnpm --filter @rag/web dev       # the web application on http://localhost:3000 (needs JWT_SECRET)
pnpm --filter @rag/web build     # production build (next build); no secret or database needed
pnpm --filter @rag/web create-user <email> administrator   # password on standard input
pnpm --filter @rag/web create-user --reset-password <email>
pnpm --filter @rag/worker worker                 # the job loop (on the server it is the Compose service)
pnpm --filter @rag/worker cli <command> [...]    # register-snapshot, build, embed, fetch, retry, cleanup, guides, discover, activate, run
pnpm --filter @rag/eval storage-test --dry-run   # storage acceptance test without model calls (tunnel open)
pnpm --filter @rag/eval storage-test --real      # the same with the embeddings (OpenRouter, cached)
pnpm --filter @rag/eval evaluate <subcommand>    # run, sweep, compare, calibrate, latency, refusal-check, builds, describe, tool-choice (docs/evaluation-method.md)
pnpm --filter @rag/eval check-questions [--questions <file>] [--composition]   # a question file against the frozen dumps
pnpm --filter @rag/eval convert-questions --dry-run   # the question drafts as the JSON Lines file (--out <file> writes it when no problem is listed; --personal <file> adds the personal-form questions)
pnpm --filter @rag/eval split ...                # the development split, drawn at the freeze with a recorded seed
```

Migrations are applied with `pnpm --filter @rag/db migrate` (`prisma migrate deploy`) through the tunnel
(`tools/tunnel.ps1`, then `-Stop`); never `migrate dev` or `migrate reset` against the KVM8. The ten
migrations up to `20261022160000_module_credentials` were applied there that way. Since Tue 27 Oct 2026
a deploy applies the pending migrations itself (`deploy/update-web.sh` runs `prisma migrate deploy` in a
one-off worker container before any container is replaced), which applied the three of that day,
`20261027120000_document_validators`, `20261027130000_user_management` and
`20261027140000_guide_served_by`.

The chat answers only when three things exist: a generator (`GENERATOR_MODEL`; without it
`POST /api/chat` answers 503 "Generator not configured"), calibrated evidence thresholds on the active
embedding (and reranker) configuration, and the BM25 index file of the active generation in
`FILES_DIR/bm25`. Until then the route answers 503, tells the student only that the assistant is
unavailable for the moment, and writes which one is missing to the server log with the request id. No test calls a model or Neptun:
generation is tested with a scripted model and the simulator.

Packages are TypeScript sources run directly by Node.js 24 (type stripping), without a build step.

The web application is deployed to the KVM8 as the Compose service `web` (127.0.0.1:3100), built on
the server from `apps/web/Dockerfile` (Next.js standalone output): `.\tools\deploy-web.ps1` sends the
sources and rebuilds it, and `.\tools\tunnel.ps1 -Web` forwards it to http://localhost:3100. The steps
and the server's files are in `deploy/README.md`.

## Configuration

Configuration comes from `.env` in this folder, the one env file of the thesis project (git ignores
it). Only the variables below are read from it; a variable set in the shell takes precedence over
the file, even when empty (`OCR_MODEL= pnpm ... dump` runs without OCR). The variables marked
"process environment" are read from the shell or the Compose service alone, never from the file. The
server scripts (`tools/*.ps1`, the storage test's backup step) read `SERVER_HOST`, `SERVER_USER` and `SERVER_SSH_KEY` from
the same file themselves. On the server the same variables come from `/opt/rag-assistant/.env`
through `deploy/compose.yaml`.

| Variable | Purpose |
|----------|---------|
| `OPENROUTER_API_KEY` | OpenRouter key |
| `OPENROUTER_BASE_URL` | Optional, defaults to `https://openrouter.ai/api/v1` |
| `OCR_MODEL` | Vision model for OCR; OCR is off when it is not set |
| `OCR_BACKEND` | `openrouter` (default) or `openai-compatible` for a local server |
| `OCR_PROVIDER` | OpenRouter only: the upstream endpoint the model is pinned to, e.g. `google-vertex/eu` |
| `OCR_BASE_URL` | `openai-compatible` only: the server, e.g. `http://localhost:11434/v1` (Ollama) or `http://localhost:8080/v1` (llama.cpp) |
| `OCR_API_KEY` | `openai-compatible` only, optional |
| `GENERATOR_MODEL` | The answering model; nothing is generated while it is not set |
| `GENERATOR_BACKEND` | `openrouter` (default) or `openai-compatible` for a local server |
| `GENERATOR_PROVIDER` | OpenRouter only: the upstream endpoint the generator is pinned to, or a comma-separated list of endpoints tried in order |
| `GENERATOR_BASE_URL` | `openai-compatible` only: the server, e.g. `http://localhost:8080/v1` |
| `GENERATOR_API_KEY` | `openai-compatible` only, optional |
| `DATABASE_URL` | PostgreSQL connection string; on the laptop the SSH tunnel to the KVM8 (`tools/tunnel.ps1`) |
| `FILES_DIR` | Web application: the data volume; the BM25 index files are read from `FILES_DIR/bm25` |
| `NEPTUN_MODE` | Web application: `live` (default), the adapter over the student web, or `simulator`, which only the automated tests use |
| `NEPTUN_BASE_URL` | The student web API the live adapter reads; the Óbuda instance by default |
| `JWT_SECRET` | Web application: the key that signs the access tokens, at least 32 characters (e.g. `openssl rand -base64 48`) |
| `REGISTRATION_DOMAINS` | Web application, optional: comma-separated e-mail domains allowed to register; any domain when empty |
| `FETCH_ALLOWED_HOSTS` | The fetcher's allow-list, host names separated by commas or spaces; `uni-obuda.hu` and its subdomains when empty |
| `FETCH_CONTACT` | Process environment: the contact address in the fetcher's user agent (`administrator@example.org` in the Compose file) |
| `PUBLIC_RATE_LIMIT` | Web application, optional: the public API's windows per address, `20/minute,500/day` by default |
| `PUBLIC_DAILY_MODEL_CALLS` | Web application, optional: the public API's daily cap on model calls, 2000 by default |
| `PUBLIC_BASE_URL` | Web application, optional: the origin the public API and the system addresses name, the public host by default |
| `PUBLIC_API_DEPRECATION`, `PUBLIC_API_SUNSET`, `PUBLIC_API_DEPRECATION_LINK` | Web application, optional: the Deprecation and Sunset announcement of `/api/v1/` |
| `CHAT_CROSS_LINGUAL` | Process environment: `en` (default), `both` or `off`, the cross-lingual query of the chat |
| `CHAT_UPCOMING_DOCUMENTS` | Process environment: documents valid from the next semester are admitted unless it is `off` |
| `CHAT_LANGUAGE_PREFERENCE` | Process environment: `context` (default) or `ranked_list` (the evaluated rule), where a language version displaces the other |
| `WORKER_NAME` | Process environment, optional: the name a second queue worker claims its jobs under, `queue` by default |
| `TOKENISER_CACHE_DIR` | Process environment, optional: the cache of the pinned XLM-R tokeniser, `code/.cache/tokenisers` by default; `/data/files/.cache/tokenisers` on the data volume in both containers |
| `VECTOR_CACHE_DIR` | Process environment, optional: the vector cache of the embeddings, `code/.cache/embeddings` by default; `/data/files/.cache/embeddings` on the data volume in the worker container |

On OpenRouter every request carries `data_collection: "deny"`, `zdr: true` and the pinned upstream
endpoint with fallbacks off, so it fails visibly rather than moving to another provider. The pinned
endpoint must accept images: OpenRouter's endpoint list shows which zero-data-retention endpoints do.
A local server receives the same request without the routing fields, and nothing leaves the machine.
Moving from one to the other is a change of these variables only.

The OCR model is used only for PDF pages without text in their body. Pages are rendered with pdf.js's
WebAssembly image decoders, so JBIG2 and JPEG 2000 scans (the usual scanner formats) reach the model
as images, not blank pages. The prompt asks for a verbatim Markdown transcription; an answer wrapped in
a code fence is unwrapped. Output is capped at 4,096 tokens per page, a page that reaches the cap fails
instead of being stored cut off, and a rate-limited request is retried five times with exponential
backoff. Choose the model by fidelity, not size: some vision models paraphrase instead of transcribing.

## Parsers

All parsers emit the block model of `packages/shared/src/blocks.ts`: headings (levels 1 to 4), paragraphs,
list items, table headers and table rows, with page numbers for PDF.

- PDF: pdf.js text items; headings from font size, capitals, centred short lines and numbering
  (`45. §`, `2.1`, `Chapter 3`), never from rotated margin text or run-in list items; paragraphs
  rebuilt from lines, with breaks taken from the document's own line spacing and hyphenated words
  joined; running headers and footers (also alternating ones), page numbers and contents pages removed.
  Tables come from three readers, tried in this order:
  - drawn borders (`pdf-lattice.ts`): the grid is rebuilt from the cell borders, merged cells from the
    missing borders; a cell merged down over several rows is repeated on each of them;
  - week-grid timetables (`pdf-timetable.ts`): weekday headings, time slots and lesson boxes give one
    record per lesson: day, start, end, contents;
  - text aligned in columns (`pdf-tables.ts`): a first-column cell centred over stacked sub-rows becomes
    one record per sub-row; lists set with tab stops, numbered headings and label and value pairs stay text.
- HTML: main content with navigation, footer and cookie banners removed; charset from the MIME type or meta tag.
- DOCX: mammoth to HTML, then the HTML parser.
- XLSX: exceljs, row as record. Each sheet gives a heading; tables separated by empty rows are read
  one by one with their title rows as paragraphs. Headers of up to four rows are combined
  ("Félévek 1. ea"), including a semester label typed into one cell of its sub-columns. Day grids give
  one record per day: a weekday row over one row per period (event calendar: week, day, date, event)
  or a weekday row repeated per week with labelled rows (dual training timetable: week, day, date,
  task, mentor). Merged cells repeat their value, times read as `HH:MM`, dates as `YYYY-MM-DD`; hidden
  sheets and rows are skipped. Checked on the university's own event calendar, curricula and timetables.

## Neptun

The live adapter (`packages/neptun/src/live`) reads the student web of the Óbuda instance with the
bearer token of the session's link, through response schemas written from the shapes recorded on
2 Oct 2026 (`docs/neptun-shapes.md`). `NEPTUN_MODE=live` is the default; the student links Neptun on
the profile page with the student's own code and password, which serve the one login request and are
never stored, so a link lasts for that session only.
`pnpm --filter @rag/neptun live-check` runs the six tools once on the student's own account (the
credentials typed at the terminal) and prints row counts and field names only.

The simulator (`packages/neptun/src/simulator`) stands in for Neptun in the automated tests only. Its
test student is in the third semester of the CSE BSc (F curriculum) in term 2026/27/1. Three accounts,
all with the password `simulator`, exercise the login contract: `SIM001` links at once, `SIM2FA` asks
for the one-time code `123456`, and `SIMCAP` stops at a captcha.
