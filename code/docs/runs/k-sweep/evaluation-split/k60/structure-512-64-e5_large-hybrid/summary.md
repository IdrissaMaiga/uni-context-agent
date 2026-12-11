# Run structure-512-64-e5_large-hybrid-k60

Stage k-sweep. Chunk configuration structure-512-64, embedding e5_large, method hybrid, reranking off, k = 60, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.385 | 0.510 | 0.552 | 0.688 | 0.449 | 0.512 | 0.615 |
| administrative_processes (12) | 0.417 | 0.583 | 0.667 | 0.750 | 0.503 | 0.562 | 0.667 |
| courses (12) | 0.250 | 0.458 | 0.458 | 0.667 | 0.343 | 0.432 | 0.625 |
| deadlines (12) | 0.333 | 0.417 | 0.500 | 0.583 | 0.392 | 0.437 | 0.583 |
| requirements (12) | 0.542 | 0.583 | 0.583 | 0.750 | 0.558 | 0.616 | 0.583 |
| both-language (20) | 0.525 | 0.700 | 0.800 | 0.900 | 0.609 | 0.687 | 0.800 |
| one-language (28) | 0.286 | 0.375 | 0.375 | 0.536 | 0.335 | 0.387 | 0.482 |
| other-language-only (14) | 0.000 | 0.071 | 0.071 | 0.214 | 0.048 | 0.087 | 0.214 |
| hu questions (24) | 0.542 | 0.688 | 0.729 | 0.875 | 0.615 | 0.682 | 0.771 |
| en questions (24) | 0.229 | 0.333 | 0.375 | 0.500 | 0.283 | 0.342 | 0.458 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 26, other language 3, both 0, none 19; in the first five ranked chunks same language 25, other language 1, both 0, none 22.

Retrieval latency of the accuracy run: median 2060 ms, interquartile range 1707 to 2504 ms, p95 5046 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1588 ms, interquartile range 1254 to 1943 ms, p95 4491 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
