# Run fixed-256-64-qwen3_4b-dense

Stage calibration. Chunk configuration fixed-256-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.292 | 0.500 | 0.625 | 0.833 | 0.404 | 0.529 | 0.833 |
| administrative_processes (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| courses (4) | 0.125 | 0.250 | 0.375 | 0.750 | 0.150 | 0.356 | 0.750 |
| deadlines (4) | 0.500 | 0.500 | 0.750 | 0.750 | 0.563 | 0.608 | 0.750 |
| requirements (2) | 0.000 | 0.500 | 0.500 | 1.000 | 0.250 | 0.428 | 1.000 |
| both-language (4) | 0.250 | 0.750 | 0.750 | 1.000 | 0.500 | 0.622 | 1.000 |
| one-language (8) | 0.313 | 0.375 | 0.563 | 0.750 | 0.356 | 0.482 | 0.750 |
| other-language-only (4) | 0.375 | 0.500 | 0.750 | 0.750 | 0.396 | 0.545 | 0.750 |
| hu questions (6) | 0.167 | 0.333 | 0.417 | 0.833 | 0.322 | 0.444 | 0.833 |
| en questions (6) | 0.417 | 0.667 | 0.833 | 0.833 | 0.486 | 0.613 | 0.833 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 7, other language 3, both 0, none 2; in the first five ranked chunks same language 4, other language 3, both 0, none 5.

Retrieval latency of the accuracy run: median 1581 ms, interquartile range 1517 to 1896 ms, p95 2607 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1218 ms, interquartile range 1166 to 1544 ms, p95 2278 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
