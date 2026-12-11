# Run structure-512-64-e5_large-hybrid

Stage dry-run. Chunk configuration structure-512-64, embedding e5_large, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens.
Question set 5cd5fc4d4df8 (10 answerable, 4 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5e7f13820830 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (10) | 0.450 | 0.750 | 0.750 | 0.750 | 0.521 | 0.613 | 0.750 |
| administrative_processes (4) | 0.500 | 1.000 | 1.000 | 1.000 | 0.708 | 0.783 | 1.000 |
| courses (2) | 0.250 | 0.250 | 0.250 | 0.250 | 0.000 | 0.250 | 0.250 |
| deadlines (2) | 0.500 | 0.500 | 0.500 | 0.500 | 0.520 | 0.500 | 0.500 |
| requirements (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.667 | 0.750 | 1.000 |

Retrieval latency: median 2360 ms, interquartile range 2082 to 2742 ms, p95 3733 ms.
