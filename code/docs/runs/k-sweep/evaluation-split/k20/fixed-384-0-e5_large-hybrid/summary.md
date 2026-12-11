# Run fixed-384-0-e5_large-hybrid-k20

Stage k-sweep. Chunk configuration fixed-384-0, embedding e5_large, method hybrid, reranking off, k = 20, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.385 | 0.521 | 0.563 | 0.625 | 0.461 | 0.506 | 0.625 |
| administrative_processes (12) | 0.500 | 0.667 | 0.667 | 0.667 | 0.569 | 0.594 | 0.667 |
| courses (12) | 0.167 | 0.250 | 0.417 | 0.583 | 0.260 | 0.340 | 0.583 |
| deadlines (12) | 0.417 | 0.500 | 0.500 | 0.500 | 0.458 | 0.469 | 0.500 |
| requirements (12) | 0.458 | 0.667 | 0.667 | 0.750 | 0.556 | 0.619 | 0.750 |
| both-language (20) | 0.575 | 0.850 | 0.850 | 0.900 | 0.700 | 0.760 | 0.900 |
| one-language (28) | 0.250 | 0.286 | 0.357 | 0.429 | 0.290 | 0.324 | 0.429 |
| other-language-only (14) | 0.000 | 0.000 | 0.071 | 0.143 | 0.023 | 0.050 | 0.143 |
| hu questions (24) | 0.542 | 0.708 | 0.750 | 0.792 | 0.630 | 0.672 | 0.792 |
| en questions (24) | 0.229 | 0.333 | 0.375 | 0.458 | 0.291 | 0.339 | 0.458 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 2, both 0, none 18; in the first five ranked chunks same language 25, other language 1, both 0, none 22.

Retrieval latency of the accuracy run: median 2041 ms, interquartile range 1706 to 2442 ms, p95 7384 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1599 ms, interquartile range 1237 to 1948 ms, p95 6608 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
