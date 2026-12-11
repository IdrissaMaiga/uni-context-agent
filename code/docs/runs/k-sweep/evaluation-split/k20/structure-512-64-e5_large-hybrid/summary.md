# Run structure-512-64-e5_large-hybrid-k20

Stage k-sweep. Chunk configuration structure-512-64, embedding e5_large, method hybrid, reranking off, k = 20, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.385 | 0.510 | 0.573 | 0.688 | 0.451 | 0.514 | 0.635 |
| administrative_processes (12) | 0.417 | 0.583 | 0.667 | 0.750 | 0.503 | 0.562 | 0.667 |
| courses (12) | 0.250 | 0.458 | 0.542 | 0.667 | 0.345 | 0.434 | 0.625 |
| deadlines (12) | 0.333 | 0.417 | 0.500 | 0.583 | 0.392 | 0.437 | 0.583 |
| requirements (12) | 0.542 | 0.583 | 0.583 | 0.750 | 0.565 | 0.623 | 0.667 |
| both-language (20) | 0.525 | 0.700 | 0.800 | 0.900 | 0.612 | 0.690 | 0.850 |
| one-language (28) | 0.286 | 0.375 | 0.411 | 0.536 | 0.337 | 0.388 | 0.482 |
| other-language-only (14) | 0.000 | 0.071 | 0.071 | 0.214 | 0.048 | 0.087 | 0.214 |
| hu questions (24) | 0.542 | 0.688 | 0.771 | 0.875 | 0.617 | 0.683 | 0.771 |
| en questions (24) | 0.229 | 0.333 | 0.375 | 0.500 | 0.286 | 0.345 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 27, other language 3, both 0, none 18; in the first five ranked chunks same language 26, other language 1, both 0, none 21.

Retrieval latency of the accuracy run: median 2166 ms, interquartile range 2036 to 2468 ms, p95 7346 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1622 ms, interquartile range 1466 to 1916 ms, p95 6782 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
