# Run structure-512-64-e5_large-hybrid-k5

Stage k-sweep. Chunk configuration structure-512-64, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.385 | 0.552 | 0.677 | 0.729 | 0.477 | 0.544 | 0.698 |
| administrative_processes (12) | 0.417 | 0.583 | 0.750 | 0.750 | 0.519 | 0.575 | 0.750 |
| courses (12) | 0.250 | 0.625 | 0.625 | 0.750 | 0.395 | 0.494 | 0.625 |
| deadlines (12) | 0.333 | 0.417 | 0.500 | 0.583 | 0.392 | 0.437 | 0.583 |
| requirements (12) | 0.542 | 0.583 | 0.833 | 0.833 | 0.600 | 0.672 | 0.833 |
| both-language (20) | 0.525 | 0.700 | 0.950 | 0.950 | 0.636 | 0.721 | 0.950 |
| one-language (28) | 0.286 | 0.446 | 0.482 | 0.571 | 0.363 | 0.418 | 0.518 |
| other-language-only (14) | 0.000 | 0.143 | 0.143 | 0.286 | 0.082 | 0.130 | 0.214 |
| hu questions (24) | 0.542 | 0.729 | 0.896 | 0.917 | 0.646 | 0.718 | 0.896 |
| en questions (24) | 0.229 | 0.375 | 0.458 | 0.542 | 0.307 | 0.371 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 3, both 0, none 15; in the first five ranked chunks same language 29, other language 2, both 1, none 16.

Retrieval latency of the accuracy run: median 2067 ms, interquartile range 1680 to 2497 ms, p95 5137 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1523 ms, interquartile range 1227 to 1830 ms, p95 4538 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
