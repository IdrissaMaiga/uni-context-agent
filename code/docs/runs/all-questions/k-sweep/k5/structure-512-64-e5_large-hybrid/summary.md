# Run structure-512-64-e5_large-hybrid-k5

Stage all-questions. Chunk configuration structure-512-64, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.383 | 0.550 | 0.683 | 0.725 | 0.470 | 0.544 | 0.700 |
| administrative_processes (14) | 0.357 | 0.643 | 0.786 | 0.786 | 0.505 | 0.574 | 0.786 |
| courses (16) | 0.281 | 0.563 | 0.563 | 0.656 | 0.359 | 0.464 | 0.563 |
| deadlines (16) | 0.375 | 0.438 | 0.563 | 0.625 | 0.434 | 0.480 | 0.625 |
| requirements (14) | 0.536 | 0.571 | 0.857 | 0.857 | 0.604 | 0.678 | 0.857 |
| both-language (24) | 0.479 | 0.708 | 0.958 | 0.958 | 0.617 | 0.708 | 0.958 |
| one-language (36) | 0.319 | 0.444 | 0.500 | 0.569 | 0.372 | 0.434 | 0.528 |
| other-language-only (18) | 0.000 | 0.111 | 0.167 | 0.278 | 0.077 | 0.125 | 0.222 |
| hu questions (30) | 0.550 | 0.733 | 0.900 | 0.917 | 0.636 | 0.722 | 0.900 |
| en questions (30) | 0.217 | 0.367 | 0.467 | 0.533 | 0.304 | 0.366 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 4, both 0, none 19; in the first five ranked chunks same language 36, other language 3, both 1, none 20.

Retrieval latency of the accuracy run: median 2171 ms, interquartile range 1848 to 2450 ms, p95 4308 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1675 ms, interquartile range 1311 to 1945 ms, p95 3608 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
