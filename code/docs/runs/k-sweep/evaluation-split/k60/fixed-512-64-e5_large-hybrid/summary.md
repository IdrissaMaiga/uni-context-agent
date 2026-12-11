# Run fixed-512-64-e5_large-hybrid-k60

Stage k-sweep. Chunk configuration fixed-512-64, embedding e5_large, method hybrid, reranking off, k = 60, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.448 | 0.552 | 0.583 | 0.729 | 0.516 | 0.572 | 0.625 |
| administrative_processes (12) | 0.583 | 0.667 | 0.667 | 0.750 | 0.633 | 0.660 | 0.667 |
| courses (12) | 0.250 | 0.375 | 0.417 | 0.750 | 0.358 | 0.458 | 0.583 |
| deadlines (12) | 0.417 | 0.500 | 0.500 | 0.583 | 0.458 | 0.488 | 0.500 |
| requirements (12) | 0.542 | 0.667 | 0.750 | 0.833 | 0.612 | 0.681 | 0.750 |
| both-language (20) | 0.675 | 0.800 | 0.850 | 0.950 | 0.739 | 0.798 | 0.850 |
| one-language (28) | 0.286 | 0.375 | 0.393 | 0.571 | 0.356 | 0.410 | 0.464 |
| other-language-only (14) | 0.000 | 0.000 | 0.000 | 0.286 | 0.045 | 0.099 | 0.143 |
| hu questions (24) | 0.583 | 0.771 | 0.833 | 0.917 | 0.689 | 0.748 | 0.833 |
| en questions (24) | 0.313 | 0.333 | 0.333 | 0.542 | 0.343 | 0.395 | 0.417 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 2, both 0, none 18; in the first five ranked chunks same language 28, other language 0, both 0, none 20.

Retrieval latency of the accuracy run: median 2137 ms, interquartile range 1912 to 2381 ms, p95 3237 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1558 ms, interquartile range 1460 to 1761 ms, p95 2579 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
