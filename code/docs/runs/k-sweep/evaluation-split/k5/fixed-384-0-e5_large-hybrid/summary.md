# Run fixed-384-0-e5_large-hybrid-k5

Stage k-sweep. Chunk configuration fixed-384-0, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.385 | 0.563 | 0.615 | 0.625 | 0.466 | 0.511 | 0.615 |
| administrative_processes (12) | 0.500 | 0.667 | 0.667 | 0.667 | 0.569 | 0.594 | 0.667 |
| courses (12) | 0.167 | 0.417 | 0.542 | 0.583 | 0.289 | 0.367 | 0.542 |
| deadlines (12) | 0.333 | 0.500 | 0.500 | 0.500 | 0.403 | 0.428 | 0.500 |
| requirements (12) | 0.542 | 0.667 | 0.750 | 0.750 | 0.604 | 0.656 | 0.750 |
| both-language (20) | 0.575 | 0.850 | 0.900 | 0.900 | 0.696 | 0.757 | 0.900 |
| one-language (28) | 0.250 | 0.357 | 0.411 | 0.429 | 0.302 | 0.336 | 0.411 |
| other-language-only (14) | 0.000 | 0.143 | 0.143 | 0.143 | 0.048 | 0.071 | 0.143 |
| hu questions (24) | 0.583 | 0.708 | 0.771 | 0.792 | 0.651 | 0.689 | 0.771 |
| en questions (24) | 0.188 | 0.417 | 0.458 | 0.458 | 0.281 | 0.334 | 0.458 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 27, other language 2, both 0, none 19; in the first five ranked chunks same language 27, other language 2, both 0, none 19.

Retrieval latency of the accuracy run: median 1949 ms, interquartile range 1609 to 2332 ms, p95 3478 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1423 ms, interquartile range 1204 to 1807 ms, p95 2680 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
