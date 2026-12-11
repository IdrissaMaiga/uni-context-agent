# Run fixed-256-64-e5_large-bm25

Stage all-questions. Chunk configuration fixed-256-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.244 | 0.375 | 0.425 | 0.500 | 0.306 | 0.364 | 0.500 |
| administrative_processes (14) | 0.357 | 0.429 | 0.429 | 0.643 | 0.422 | 0.472 | 0.643 |
| courses (16) | 0.156 | 0.281 | 0.344 | 0.375 | 0.201 | 0.260 | 0.375 |
| deadlines (16) | 0.125 | 0.250 | 0.375 | 0.438 | 0.202 | 0.258 | 0.438 |
| requirements (14) | 0.369 | 0.571 | 0.571 | 0.571 | 0.429 | 0.497 | 0.571 |
| both-language (24) | 0.465 | 0.667 | 0.667 | 0.708 | 0.539 | 0.599 | 0.708 |
| one-language (36) | 0.097 | 0.181 | 0.264 | 0.361 | 0.150 | 0.208 | 0.361 |
| other-language-only (18) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (30) | 0.272 | 0.417 | 0.517 | 0.667 | 0.345 | 0.438 | 0.667 |
| en questions (30) | 0.217 | 0.333 | 0.333 | 0.333 | 0.267 | 0.290 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 0, both 0, none 30; in the first five ranked chunks same language 25, other language 0, both 0, none 35.

Retrieval latency of the accuracy run: median 2202 ms, interquartile range 1905 to 2379 ms, p95 2843 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 2 ms; dense (query embedding and search) median 1820 ms, interquartile range 1579 to 2000 ms, p95 2304 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
