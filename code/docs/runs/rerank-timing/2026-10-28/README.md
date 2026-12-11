# Reranker timing, 28 October 2026

The first timing of the reranker (architecture.md, Section 10.3: the reranker is timed once on twenty queries before any write-up). It ran on the development laptop with the database on the KVM8 through the SSH tunnel and other processes running, so it is not the dedicated latency session of Section 10.3; that session measures the production configuration on the deployment target in week 11. No result of the thesis comes from this record.

## What ran

- Date: 28 October 2026, 12:24 to 12:28 local time (11:24 to 11:28 UTC), 20 queries, 5 repeats, depth 10. Command: `pnpm --filter @rag/eval rerank-timing --queries 20 --repeats 5 --depth 10`.
- Machine: the development laptop (Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0). Database: PostgreSQL 17.11 (Debian 17.11-1.pgdg12+2), pgvector 0.8.6, the rag-assistant Compose project on the KVM8, through the SSH tunnel on localhost:5433.
- Code: commit `057c35e2a6297f311f6255ceaff1b14af351929d`, recorded with the dirty flag because the working tree held uncommitted changes.
- Reranker: `Qwen/Qwen3-Reranker-8B` through `https://openrouter.ai/api/v1`, pinned to Fireworks with fallbacks off and the routing policy (`data_collection: "deny"`, `zdr: true`); configuration `qwen3_reranker_8b`, depth 10 (configured 10), max document tokens 256. Every document was cut to the first 256 tokens of the pinned XLM-R tokeniser before it was sent, as the chat and the evaluation command send it. Served by: Fireworks (generation records: Fireworks). One HTTP attempt was allowed 30 s; the adapter retries a rate limit or a server error up to five times with backoff inside the measured call, and the attempts column of calls.csv shows where that happened (0 of 120 calls).
- Candidates: the active configuration `structure-512-64` (1464 vectors, BM25 generation 1) with `e5_large` (`intfloat/multilingual-e5-large`, pinned to DeepInfra, served by DeepInfra), hybrid, N = 30, k = 10, the snapshot date 2026-10-15 as the date of every query. The top 10 fused candidates of each query, with their texts from `loadChunkTexts`, are the reranker's input (1655 to 2560 XLM-R tokens per set).
- Queries: the 14 questions of `docs/questions/pilot-2026-10-15.jsonl` (10 answerable, 4 refusal) and the first 6 answerable question texts of `docs/question-drafts.md` (P06-HU, P06-EN, P07-HU, P07-EN, P08-HU, P08-EN), which are unchecked drafts and serve here as latency probes only: their text and language were taken, no ground truth. 10 Hungarian, 10 English.
- Calls: 120 rerank calls (100 alone in the interleaved rounds, 20 inside the complete retrievals), 0 failed (0 timed out); 60 retrievals. Query embeddings: 61 calls, 2007 tokens, USD 0.000020.
- Cost: USD 0.0955 for the 120 rerank calls priced by OpenRouter (all from the generation records); USD 0.0955 in all with the embeddings. The model check of 2 October sent ten short public passages; here every document is cut to 256 tokens.

## Rerank call alone

Per query the median of its 5 calls; over the 20 queries with a median, the median, the interquartile range (first to third quartile, with the width) and p95 of those medians. A failed call counts in the failures and carries no latency.

| Measurement | Queries | Median (ms) | Interquartile range (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| Rerank call (per-query medians) | 20 | 439 | 400 to 473 (73) | 508 | 372 | 543 |

| Query | Language | Source | Documents | XLM-R tokens | Median (ms) | Min (ms) | Max (ms) | Calls | Failures |
|---|---|---|---|---|---|---|---|---|---|
| SQ1-hu | hu | pilot | 10 | 2439 | 382 | 364 | 518 | 5 | 0 |
| SQ1-en | en | pilot | 10 | 2309 | 410 | 361 | 2204 | 5 | 0 |
| SQ2-hu | hu | pilot | 10 | 2287 | 448 | 367 | 988 | 5 | 0 |
| SQ2-en | en | pilot | 10 | 2424 | 405 | 363 | 633 | 5 | 0 |
| SQ3-hu | hu | pilot | 10 | 2279 | 543 | 472 | 930 | 5 | 0 |
| SQ3-en | en | pilot | 10 | 2177 | 450 | 353 | 474 | 5 | 0 |
| SQ4-hu | hu | pilot | 10 | 2444 | 507 | 472 | 933 | 5 | 0 |
| SQ4-en | en | pilot | 10 | 2432 | 454 | 369 | 591 | 5 | 0 |
| SQ5-hu | hu | pilot | 10 | 1769 | 400 | 388 | 451 | 5 | 0 |
| SQ5-en | en | pilot | 10 | 1803 | 413 | 370 | 526 | 5 | 0 |
| RC1 | hu | pilot | 10 | 2560 | 499 | 470 | 681 | 5 | 0 |
| RC2 | en | pilot | 10 | 2560 | 470 | 373 | 490 | 5 | 0 |
| RC3 | hu | pilot | 10 | 2560 | 504 | 484 | 1232 | 5 | 0 |
| RC4 | en | pilot | 10 | 2213 | 430 | 372 | 1836 | 5 | 0 |
| P06-HU | hu | draft | 10 | 2425 | 372 | 356 | 551 | 5 | 0 |
| P06-EN | en | draft | 10 | 2308 | 481 | 370 | 622 | 5 | 0 |
| P07-HU | hu | draft | 10 | 2416 | 453 | 365 | 638 | 5 | 0 |
| P07-EN | en | draft | 10 | 1655 | 399 | 369 | 609 | 5 | 0 |
| P08-HU | hu | draft | 10 | 2427 | 376 | 361 | 449 | 5 | 0 |
| P08-EN | en | draft | 10 | 2179 | 386 | 370 | 495 | 5 | 0 |

Rounds (median over the queries of each round; round 1 holds the first calls of the session):

| Round | Median over queries (ms) | Calls | Failures |
|---|---|---|---|
| 1 | 451 | 20 | 0 |
| 2 | 474 | 20 | 0 |
| 3 | 399 | 20 | 0 |
| 4 | 421 | 20 | 0 |
| 5 | 472 | 20 | 0 |

The first round was no slower than the later rounds (median 451 ms against 446 ms over rounds 2 to 5); no cold start shows in the rounds. The first rerank call of the session took 518 ms.

## Complete retrieval with and without reranking

Once per query, the production `retrieve` of the active configuration with reranking off and on (the order of the two alternated by query), from the call to the ranked list. Both include the query embedding call to OpenRouter and the dense search through the tunnel; with reranking the chunk texts are read from the database and the rerank call is made. The candidate pass is the earlier retrieval without reranking that produced the reranker's input.

| Measurement | Queries | Median (ms) | Interquartile range (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| Retrieval without reranking | 20 | 1894 | 1548 to 2088 (540) | 2668 | 1081 | 3016 |
| Retrieval with reranking | 20 | 2590 | 2122 to 2929 (807) | 3471 | 1866 | 3870 |
| Rerank step inside the retrieval (texts and call) | 20 | 595 | 537 to 658 (121) | 906 | 479 | 1077 |
| Query embedding and dense search inside the retrieval | 40 | 1921 | 1522 to 2210 (688) | 2922 | 1080 | 3188 |
| Candidate pass (retrieval without reranking, earlier) | 20 | 2121 | 1841 to 2431 (590) | 2632 | 1511 | 3398 |

## Reading

On this path a rerank call of 10 documents takes a median of 439 ms, with a p95 of 508 ms, and the rerank step inside the retrieval (the chunk texts from the database and the call) a median of 595 ms.
The complete retrieval takes a median of 2590 ms with reranking against 1894 ms without, with a p95 of 3471 against 2668 ms; the query embedding call and the dense search through the tunnel take a median of 1921 ms of either.
On this path the reranked retrieval therefore exceeds the 2 s budget at the median and exceeds it at p95, while the unreranked retrieval stays within it at the median and exceeds it at p95.
The p95 of the rerank call lies 69 ms above its median (1.16 times the median), so the call stays close to its typical time at p95 on this path.
The dedicated session of week 11 measures the production configuration on the deployment target, with the database beside the application and no tunnel; the figures here are laptop figures through the tunnel, and no result of the thesis comes from this record.

Files: `summary.json` (everything above in machine-readable form, with the per-query rows and the chunk ids of every input), `calls.csv` (one row per call in the order made: phase, kind, round, query, wall time, outcome, HTTP attempts and statuses, serving provider, generation id, usage, cost, document sizes and the retrieval timings).

Note: the command ran from the working tree of commit 057c35e with its change to cut the documents to 256 tokens, committed right after as 168edd1; the first run of the morning, which sent the documents whole, was discarded.
