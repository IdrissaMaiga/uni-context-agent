# Dry run of the evaluation chain, Mon 19 October 2026

This directory holds the first end-to-end exercise of the evaluation command (`packages/eval/src/cli/evaluate.ts`) over the five index builds of the chunking comparison. It proves the chain (question file, ground-truth resolution against the frozen dumps, production retrieval and context assembly, metrics, run records in the database, run files, k sweep, comparison) and surfaces defects. The questions are the ten unfrozen pilot questions of Thu 15 October and four refusal candidates, all development material. No number on this page is a result of the thesis: the frozen question set and the comparative runs of Section 10.2 come in November.

## What ran

- Date: 19 October 2026, 15:48 to 16:20 local time (13:48 to 14:20 UTC), stage label `dry-run`, seed 20261015.
- Machine: the development laptop (Intel Core i7-14650HX, 24 logical CPUs, 64 GB, Windows 11 10.0.26200, Node.js 24.21.0). The database (PostgreSQL 17 with pgvector 0.8.6) is the `rag-assistant` Compose project on the KVM8, reached through the SSH tunnel on localhost:5433. Query embeddings: `intfloat/multilingual-e5-large` through OpenRouter, pinned to DeepInfra, which served every call.
- Code: commit `5e7f13820830b5dcd6183ffec12cee2af768a440`, recorded with the dirty flag because the working tree held uncommitted changes (the evaluation command and the question file of this dry run, and other work of the day in the web application, the worker and the ingestion pipeline); code tag `eval-code-2026-10-19` points to the same commit, which was made after the builds of the morning. The retrieval, chunking and harness code the runs executed is the committed one; the parsers and chunkers were not changed during the day.
- Builds: the five stage 1 chunk configurations with `e5_large`, built on 19 October by the worker (`structure-512-64` 1,464 chunks, `fixed-256-64` 2,147, `fixed-512-64` 899, `fixed-384-0` 1,053, `semantic-512` 2,424), each at BM25 generation 1. The active configuration is `structure-512-64` with `e5_large`, hybrid, N = 30, k = 10, budget 3,000 tokens, reranking off; the runs take N and the budget from it.
- Questions: `docs/questions/pilot-2026-10-15.jsonl` (SHA-256 `5cd5fc4d4df81ab40daf7e159ceedd19a9ea99524211bad618897fd4b743d46e`), 14 pilot questions: 10 answerable (five cross-lingual pairs SQ1 to SQ5, with 17 marked units in 10 groups) and 4 refusal candidates (RC1 to RC4). Snapshot 2026-10-15 (checksum `9c5e1802904a1be4ff14144ca36436fa7493db3414bb7b3a1891a2b3482bd76c`), 103 document versions, the date passed as the date of every question; the evidence gate off, asserted by the harness.
- Runs: 15 (five builds, three methods, k = 10, no reranking), then the k sweep (20 further hybrid runs under `docs/runs/k-sweep/2026-10-19/`, stage `k-sweep`) and one comparison. Every run has its `EvaluationRun` row with 14 `EvaluationResult` rows, and its files (`manifest.json`, `results.json`, `results.csv`, `summary.json`, `summary.md`).
- Cost: the dry run embedded 210 queries (5,910 tokens, USD 0.000059) and the sweep 280 (7,880 tokens, USD 0.000079); USD 0.00014 in all, at USD 0.01 per million tokens. Passages were not embedded again.

## Means per run

| Chunk configuration | Method | Recall@budget | Recall@5 | Recall@10 | MRR | nDCG@10 | Latency median (ms) | Interquartile range (ms) | p95 (ms) |
|---|---|---|---|---|---|---|---|---|---|
| structure-512-64 | bm25 | 0.650 | 0.550 | 0.750 | 0.409 | 0.527 | 2134 | 1900 to 2581 | 4466 |
| structure-512-64 | dense | 0.750 | 0.750 | 0.750 | 0.512 | 0.577 | 2340 | 2164 to 3070 | 12792 |
| structure-512-64 | hybrid | 0.750 | 0.750 | 0.750 | 0.521 | 0.613 | 2360 | 2082 to 2742 | 3733 |
| fixed-256-64 | bm25 | 0.600 | 0.600 | 0.600 | 0.424 | 0.483 | 2565 | 2093 to 3407 | 7311 |
| fixed-256-64 | dense | 0.800 | 0.700 | 0.800 | 0.471 | 0.545 | 2319 | 2020 to 2648 | 5161 |
| fixed-256-64 | hybrid | 0.800 | 0.600 | 0.800 | 0.457 | 0.548 | 2686 | 2220 to 3224 | 9017 |
| fixed-512-64 | bm25 | 0.700 | 0.700 | 0.700 | 0.478 | 0.528 | 2392 | 2085 to 4695 | 11435 |
| fixed-512-64 | dense | 0.700 | 0.700 | 0.800 | 0.472 | 0.545 | 3076 | 2441 to 3979 | 12200 |
| fixed-512-64 | hybrid | 0.800 | 0.800 | 0.800 | 0.530 | 0.593 | 2453 | 2331 to 3008 | 5716 |
| fixed-384-0 | bm25 | 0.450 | 0.450 | 0.650 | 0.368 | 0.441 | 2683 | 2191 to 4251 | 6696 |
| fixed-384-0 | dense | 0.700 | 0.700 | 0.750 | 0.450 | 0.521 | 2521 | 2336 to 3046 | 5126 |
| fixed-384-0 | hybrid | 0.750 | 0.750 | 0.750 | 0.468 | 0.541 | 2348 | 2062 to 3876 | 6555 |
| semantic-512 | bm25 | 0.600 | 0.600 | 0.600 | 0.358 | 0.413 | 2074 | 1791 to 2414 | 4732 |
| semantic-512 | dense | 0.800 | 0.600 | 0.700 | 0.374 | 0.442 | 2573 | 2260 to 4428 | 22278 |
| semantic-512 | hybrid | 0.700 | 0.700 | 0.700 | 0.378 | 0.449 | 3270 | 2561 to 4880 | 10977 |

Means over the 10 answerable questions; latency over all 14, measured from the retrieval call to the assembled context, so it includes the query embedding call to OpenRouter and the dense search through the tunnel. These are not the latency figures of Section 10.3, which come from a dedicated session with five repeats per query; the medians here are dominated by the embedding call, and the p95 values of 11 to 22 s are single cold calls of the provider.

Unlocated units: none. All 17 marked units of the 10 answerable questions were located inside their recorded blocks (checked by `pnpm --filter @rag/eval check-questions` and recorded as `unlocated: []` in every manifest).

## k sweep

Hybrid retrieval with `e5_large` over the five builds, k in {5, 10, 20, 60}, mean Recall@budget across the builds; the highest mean wins and ties go to 10.

| k | structure-512-64 | fixed-256-64 | fixed-512-64 | fixed-384-0 | semantic-512 | Mean Recall@budget |
|---|---|---|---|---|---|---|
| 5 | 0.750 | 0.800 | 0.800 | 0.750 | 0.700 | 0.760 |
| 10 (chosen) | 0.750 | 0.800 | 0.800 | 0.750 | 0.700 | 0.760 |
| 20 | 0.750 | 0.800 | 0.800 | 0.750 | 0.700 | 0.760 |
| 60 | 0.750 | 0.800 | 0.800 | 0.750 | 0.700 | 0.760 |

Chosen k = 10, by the tie rule. The tie is not a wiring fault: between k = 5 and k = 60 the fused ranked lists differ for all 14 questions of every build and the context lists for 12 to 14 of them, and MRR, Recall@3 and nDCG@10 move (for example `fixed-512-64` MRR 0.530 at k = 5 and 0.558 at k = 60). On these ten questions every marked chunk that reaches the context does so under every k, and the ones that do not reach it (the SQ1-en and SQ2-en cases below) stay outside it under every k, so Recall@budget cannot distinguish the values. Twenty-four pairs may.

## Comparison of the five hybrid runs on Recall@budget

Paired cluster bootstrap of 10,000 resamples of the five pairs, seed 20261015; simplicity order `fixed-384-0`, `fixed-512-64`, `fixed-256-64`, `structure-512-64`, `semantic-512`; then median latency, then id (`comparison-hybrid-recall-at-budget/`).

| Configuration | recall@budget | Difference from leader [95% interval] | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|
| structure-512-64-e5_large-hybrid | 0.750 | -0.050 [-0.150, 0.000] | 0 / 1 / 4 | 1.000 | no |
| fixed-256-64-e5_large-hybrid (leader) | 0.800 | | | | |
| fixed-512-64-e5_large-hybrid | 0.800 | 0.000 [0.000, 0.000] | 0 / 0 / 5 | 1.000 | no |
| fixed-384-0-e5_large-hybrid | 0.750 | -0.050 [-0.150, 0.000] | 0 / 1 / 4 | 1.000 | no |
| semantic-512-e5_large-hybrid | 0.700 | -0.100 [-0.300, 0.000] | 0 / 1 / 4 | 1.000 | no |

Leader `fixed-256-64-e5_large-hybrid` (tied with `fixed-512-64` on the mean; the lower id is the leader, deterministically). Nothing is distinguished from the leader on five pairs, so the simplicity order keeps `fixed-384-0-e5_large-hybrid` as the common base. This exercises the rule; it decides nothing.

## What looked wrong, and what was found

1. SQ2-en (the English question about the prerequisite of Szoftverfejlesztés alapjai, answered only by two Hungarian curriculum rows) was retrieved by no configuration: Recall@budget and Recall@10 are 0 in all 15 runs. The marked rows are inside one chunk of every build. BM25 never returns them (the English stemmer on the query against Hungarian-stemmed rows), and the dense branch ranks them 37th to 73rd or not at all among the 60 candidates, behind the English thesis-guide tables and subject pages. The Hungarian twin SQ2-hu reaches 1.0 in 8 runs. The subject page of NSXSFAHBNF in the snapshot states no prerequisite, so the ground truth is complete. This is the other-language-only stratum behaving as the design expects, on the hardest unit type (a spreadsheet row of codes and numbers), not a defect of the chain.
2. SQ1-en (the English question whose answer is one row of the Hungarian calendar) scored 1.0 only under `fixed-256-64` dense; it is absent from every BM25 list and sits at dense rank 4 to 16 (rank 4 only under `fixed-256-64`), which the English BM25 list pushes to rank 13 to 29 under hybrid retrieval. Same cause as above.
3. Recall@10 = 1 with Recall@budget = 0 occurs four times (`fixed-512-64` dense SQ1-en at rank 9 with five chunks in the context; `structure-512-64` and `fixed-384-0` BM25 on SQ4-hu; `fixed-384-0` BM25 on SQ1-hu, whose row is split over two chunks of which the budget admitted one). This is the budget doing what Section 10.3 says it does, and it is why Recall@budget is the primary metric. The reverse case also occurs (`semantic-512` dense SQ2-hu: rank 11 to 15, inside a context of 15 chunks).
4. No marked span is uncovered by any build. Two spans are cut inside the unit by `fixed-384-0` (the SQ1 calendar row at offset 3168 and S05 row 18 of SQ2 at 4326); the union rule with the blank-gap join handles them, and SQ1-hu scores 1.0 under `fixed-384-0` dense and hybrid.
5. Latency: slow calls, no stall. The first sweep run (`k5/structure-512-64`) took 116 s against 30 to 60 s for the others, with four query embeddings of 16 to 23 s; the p95 values of 11 to 22 s in the table above are the same kind of call (the model check of 2 October measured 11 to 13 s on the first calls to the provider, 1.6 s once warm). The tunnel answered `SELECT 1` in 0.9 s and OpenRouter in 0.6 s when checked afterwards, and the 35 runs all began within seconds of their process start. The embedder sends its requests without a timeout, so a hung connection would wait for the operating system; a request timeout on the query embedding is worth adding before the dedicated latency session, which records the time of day and the serving provider and repeats each query five times (Section 10.3).
6. The best cosine similarity of the refusal candidates (0.810 to 0.874) lies in the range of the answerable questions (0.807 and 0.853 for the two SQ1 questions under `structure-512-64`), as expected from multilingual-e5-large's compressed similarity scale. The threshold calibration of week 10 will have little room; this is recorded here for that step, not a defect.
7. Ranked list lengths: 30 for BM25, 60 for dense (N per language, two languages), 71 to 88 for hybrid (the union). The dense branch runs for the BM25 method too, for the gate score, so every run embeds every question once (14 calls per run).
8. No crash in the 35 runs (15 single runs and the 20 of the sweep) or the comparison; no unit unlocated; every run row and every run file written. The refusal to write over an existing run directory is covered by the harness tests and was not exercised here.

## Files

- `<chunk>-e5_large-<method>/`: one directory per run with `manifest.json` (build, method, k, question-set checksum, snapshot date and checksum, code commit and tag, models with the pinned and the serving provider, machine, seed, budget, unlocated units), `results.json` and `results.csv` (per question), `summary.json` and `summary.md` (means, breakdown by kind, latency, usage).
- `comparison-hybrid-recall-at-budget/`: `comparison.md`, `comparison.csv`, `comparison.json`.
- `../k-sweep/2026-10-19/`: `sweep.md`, `sweep.json` and the 20 run directories under `k5/`, `k10/`, `k20/`, `k60/`.
