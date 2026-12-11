# Run fixed-512-64-e5_large-hybrid-k5

Stage k-sweep. Chunk configuration fixed-512-64, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.469 | 0.656 | 0.698 | 0.750 | 0.553 | 0.606 | 0.698 |
| administrative_processes (12) | 0.667 | 0.667 | 0.667 | 0.750 | 0.681 | 0.696 | 0.667 |
| courses (12) | 0.250 | 0.625 | 0.708 | 0.833 | 0.426 | 0.530 | 0.708 |
| deadlines (12) | 0.417 | 0.500 | 0.583 | 0.583 | 0.465 | 0.494 | 0.583 |
| requirements (12) | 0.542 | 0.833 | 0.833 | 0.833 | 0.639 | 0.704 | 0.833 |
| both-language (20) | 0.675 | 0.900 | 0.900 | 0.950 | 0.758 | 0.815 | 0.900 |
| one-language (28) | 0.321 | 0.482 | 0.554 | 0.607 | 0.406 | 0.457 | 0.554 |
| other-language-only (14) | 0.000 | 0.143 | 0.286 | 0.357 | 0.087 | 0.150 | 0.286 |
| hu questions (24) | 0.625 | 0.854 | 0.854 | 0.917 | 0.728 | 0.778 | 0.854 |
| en questions (24) | 0.313 | 0.458 | 0.542 | 0.583 | 0.377 | 0.434 | 0.542 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 29, other language 4, both 0, none 15; in the first five ranked chunks same language 29, other language 4, both 0, none 15.

Retrieval latency of the accuracy run: median 2086 ms, interquartile range 1802 to 2516 ms, p95 4771 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1660 ms, interquartile range 1314 to 1963 ms, p95 4466 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
