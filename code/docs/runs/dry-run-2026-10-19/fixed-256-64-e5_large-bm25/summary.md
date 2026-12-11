# Run fixed-256-64-e5_large-bm25

Stage dry-run. Chunk configuration fixed-256-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens.
Question set 5cd5fc4d4df8 (10 answerable, 4 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5e7f13820830 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (10) | 0.350 | 0.500 | 0.600 | 0.600 | 0.424 | 0.483 | 0.600 |
| administrative_processes (4) | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 |
| courses (2) | 0.250 | 0.500 | 0.500 | 0.500 | 0.250 | 0.408 | 0.500 |
| deadlines (2) | 0.000 | 0.000 | 0.500 | 0.500 | 0.100 | 0.193 | 0.500 |
| requirements (2) | 0.000 | 0.500 | 0.500 | 0.500 | 0.271 | 0.315 | 0.500 |

Retrieval latency: median 2565 ms, interquartile range 2093 to 3407 ms, p95 7311 ms.
