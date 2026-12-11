# Reranker timing, 19 October 2026

The first timing of the reranker (architecture.md, Section 10.3: the reranker is timed once on twenty queries before any write-up). It ran on the development laptop with the database on the KVM8 through the SSH tunnel and other processes running, so it is not the dedicated latency session of Section 10.3; that session measures the production configuration on the deployment target in week 11. No result of the thesis comes from this record. The session was stopped after 3 consecutive failed calls (complete retrieval, RC1), so the tables of the complete retrieval are partial: OpenRouter answered HTTP 402 (the account's credit was exhausted) to 8 of the last 16 calls, at the query embedding or at the rerank call, and the complete retrieval was measured for 8 queries without reranking and 6 with. The rerank rounds were complete before that.

## What ran

- Date: 19 October 2026, 17:01 to 17:04 local time (15:01 to 15:04 UTC), 20 queries, 5 repeats, depth 10. Command: `pnpm --filter @rag/eval rerank-timing --queries 20 --repeats 5 --depth 10`.
- Machine: the development laptop (Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0). Database: PostgreSQL 17.11 (Debian 17.11-1.pgdg12+2), pgvector 0.8.6, the rag-assistant Compose project on the KVM8, through the SSH tunnel on localhost:5433.
- Code: commit `9cd21379dc7b4b1fce5cdde3b17e26d764a9358a`, recorded with the dirty flag because the working tree held uncommitted changes.
- Reranker: `Qwen/Qwen3-Reranker-8B` through `https://openrouter.ai/api/v1`, pinned to Fireworks with fallbacks off and the routing policy (`data_collection: "deny"`, `zdr: true`); configuration `qwen3_reranker_8b`, depth 10 (configured 10), max document tokens 256. No tokeniser is passed on this path (the chat and the evaluation command pass none), so the documents went whole, as the chat sends them. Served by: Fireworks (generation records: Fireworks). One HTTP attempt was allowed 30 s; the adapter retries a rate limit or a server error up to five times with backoff inside the measured call, and the attempts column of calls.csv shows where that happened (2 of 107 calls).
- Candidates: the active configuration `structure-512-64` (1464 vectors, BM25 generation 1) with `e5_large` (`intfloat/multilingual-e5-large`, pinned to DeepInfra, served by DeepInfra), hybrid, N = 30, k = 10, the snapshot date 2026-10-15 as the date of every query. The top 10 fused candidates of each query, with their texts from `loadChunkTexts`, are the reranker's input (2379 to 5987 XLM-R tokens per set).
- Queries: the 14 questions of `docs/questions/pilot-2026-10-15.jsonl` (10 answerable, 4 refusal) and the first 6 answerable question texts of `docs/question-drafts.md` (P06-HU, P06-EN, P07-HU, P07-EN, P08-HU, P08-EN), which are unchecked drafts and serve here as latency probes only: their text and language were taken, no ground truth. 10 Hungarian, 10 English.
- Calls: 107 rerank calls (100 alone in the interleaved rounds, 7 inside the complete retrievals), 1 failed (0 timed out); 42 retrievals, of which 7 failed before the reranker was reached. Query embeddings: 36 calls, 1080 tokens, USD 0.000011.
- Failures: 127 (SQ2-en, retrieval-with), 133 (SQ4-hu, retrieval-without), 134 (SQ4-hu, retrieval-with), 137 (SQ5-hu, retrieval-without), 138 (SQ5-hu, retrieval-with), 139 (SQ5-en, retrieval-with), 140 (SQ5-en, retrieval-without), 142 (RC1, retrieval-with); error texts: "AI_APICallError: Insufficient credits. This account never purchased credits. Make sure your key is on the correct account or org, and if so, purchase more at ht"; "Error: Qwen/Qwen3-Reranker-8B rerank failed: HTTP 402 {"error":{"message":"Insufficient credits. This account never purchased credits. Make sure your key is on ".
- Cost: USD 0.1267 for the 106 rerank calls priced by OpenRouter (all from the generation records); USD 0.1267 in all with the embeddings. The calls cost more than the model check's unit price because the documents go whole (about 400 to 500 XLM-R tokens each with the heading path) where the model check sent ten short public passages.

## Rerank call alone

Per query the median of its 5 calls; over the 20 queries with a median, the median, the interquartile range (first to third quartile, with the width) and p95 of those medians. A failed call counts in the failures and carries no latency.

| Measurement | Queries | Median (ms) | Interquartile range (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| Rerank call (per-query medians) | 20 | 522 | 474 to 571 (97) | 676 | 401 | 765 |

| Query | Language | Source | Documents | XLM-R tokens | Median (ms) | Min (ms) | Max (ms) | Calls | Failures |
|---|---|---|---|---|---|---|---|---|---|
| SQ1-hu | hu | pilot | 10 | 4326 | 765 | 474 | 1261 | 5 | 0 |
| SQ1-en | en | pilot | 10 | 4179 | 672 | 440 | 5402 | 5 | 0 |
| SQ2-hu | hu | pilot | 10 | 3763 | 401 | 381 | 3158 | 5 | 0 |
| SQ2-en | en | pilot | 10 | 3984 | 504 | 442 | 2871 | 5 | 0 |
| SQ3-hu | hu | pilot | 10 | 3357 | 586 | 464 | 1535 | 5 | 0 |
| SQ3-en | en | pilot | 10 | 3569 | 532 | 470 | 658 | 5 | 0 |
| SQ4-hu | hu | pilot | 10 | 3848 | 533 | 443 | 922 | 5 | 0 |
| SQ4-en | en | pilot | 10 | 3838 | 554 | 487 | 843 | 5 | 0 |
| SQ5-hu | hu | pilot | 10 | 2379 | 522 | 462 | 587 | 5 | 0 |
| SQ5-en | en | pilot | 10 | 2641 | 459 | 454 | 581 | 5 | 0 |
| RC1 | hu | pilot | 10 | 4857 | 522 | 452 | 573 | 5 | 0 |
| RC2 | en | pilot | 10 | 4488 | 588 | 495 | 703 | 5 | 0 |
| RC3 | hu | pilot | 10 | 4099 | 587 | 447 | 712 | 5 | 0 |
| RC4 | en | pilot | 10 | 3509 | 495 | 376 | 757 | 5 | 0 |
| P06-HU | hu | draft | 10 | 4350 | 475 | 456 | 1609 | 5 | 0 |
| P06-EN | en | draft | 10 | 3597 | 472 | 448 | 1813 | 5 | 0 |
| P07-HU | hu | draft | 10 | 4246 | 405 | 377 | 498 | 5 | 0 |
| P07-EN | en | draft | 10 | 2983 | 431 | 356 | 868 | 5 | 0 |
| P08-HU | hu | draft | 10 | 5987 | 566 | 446 | 836 | 5 | 0 |
| P08-EN | en | draft | 10 | 4273 | 520 | 430 | 1830 | 5 | 0 |

Rounds (median over the queries of each round; round 1 holds the first calls of the session):

| Round | Median over queries (ms) | Calls | Failures |
|---|---|---|---|
| 1 | 567 | 20 | 0 |
| 2 | 517 | 20 | 0 |
| 3 | 524 | 20 | 0 |
| 4 | 462 | 20 | 0 |
| 5 | 487 | 20 | 0 |

The first round was slower than the later rounds (median 567 ms against 502 ms over rounds 2 to 5), so the first calls of the session carry a cold start; the per-query medians absorb it. The first rerank call of the session took 1261 ms.

## Complete retrieval with and without reranking

Once per query, the production `retrieve` of the active configuration with reranking off and on (the order of the two alternated by query), from the call to the ranked list. Both include the query embedding call to OpenRouter and the dense search through the tunnel; with reranking the chunk texts are read from the database and the rerank call is made. The candidate pass is the earlier retrieval without reranking that produced the reranker's input.

| Measurement | Queries | Median (ms) | Interquartile range (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| Retrieval without reranking | 8 | 1784 | 1608 to 3001 (1392) | 5496 | 1245 | 5770 |
| Retrieval with reranking | 6 | 2444 | 2259 to 2622 (363) | 3261 | 2100 | 3459 |
| Rerank step inside the retrieval (texts and call) | 6 | 623 | 615 to 725 (109) | 820 | 498 | 841 |
| Query embedding and dense search inside the retrieval | 14 | 1801 | 1590 to 2231 (641) | 5260 | 1245 | 5769 |
| Candidate pass (retrieval without reranking, earlier) | 20 | 1579 | 1333 to 2181 (849) | 4990 | 1152 | 5463 |

## Reading

On this path a rerank call of 10 documents takes a median of 522 ms, with a p95 of 676 ms, and the rerank step inside the retrieval (the chunk texts from the database and the call) a median of 623 ms.
The complete retrieval takes a median of 2444 ms with reranking against 1784 ms without, with a p95 of 3261 against 5496 ms; the query embedding call and the dense search through the tunnel take a median of 1801 ms of either.
On this path the reranked retrieval therefore exceeds the 2 s budget at the median and exceeds it at p95, while the unreranked retrieval stays within it at the median and exceeds it at p95.
The p95 of the rerank call lies 154 ms above its median (1.29 times the median), so the call stays close to its typical time at p95 on this path.
The dedicated session of week 11 measures the production configuration on the deployment target, with the database beside the application and no tunnel; the figures here are laptop figures through the tunnel, and no result of the thesis comes from this record.

Files: `summary.json` (everything above in machine-readable form, with the per-query rows and the chunk ids of every input), `calls.csv` (one row per call in the order made: phase, kind, round, query, wall time, outcome, HTTP attempts and statuses, serving provider, generation id, usage, cost, document sizes and the retrieval timings).
