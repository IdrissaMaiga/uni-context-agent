# Run fixed-512-64-e5_large-bm25

Stage all-questions. Chunk configuration fixed-512-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.208 | 0.492 | 0.508 | 0.550 | 0.344 | 0.401 | 0.542 |
| administrative_processes (14) | 0.429 | 0.500 | 0.500 | 0.571 | 0.476 | 0.499 | 0.571 |
| courses (16) | 0.063 | 0.344 | 0.344 | 0.438 | 0.194 | 0.263 | 0.406 |
| deadlines (16) | 0.063 | 0.500 | 0.500 | 0.500 | 0.260 | 0.322 | 0.500 |
| requirements (14) | 0.321 | 0.643 | 0.714 | 0.714 | 0.479 | 0.552 | 0.714 |
| both-language (24) | 0.438 | 0.750 | 0.792 | 0.792 | 0.592 | 0.651 | 0.792 |
| one-language (36) | 0.056 | 0.319 | 0.319 | 0.389 | 0.179 | 0.235 | 0.375 |
| other-language-only (18) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (30) | 0.200 | 0.650 | 0.683 | 0.767 | 0.421 | 0.512 | 0.750 |
| en questions (30) | 0.217 | 0.333 | 0.333 | 0.333 | 0.267 | 0.290 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 32, other language 0, both 0, none 28; in the first five ranked chunks same language 30, other language 0, both 0, none 30.

Retrieval latency of the accuracy run: median 2270 ms, interquartile range 1982 to 2551 ms, p95 3207 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1936 ms, interquartile range 1673 to 2226 ms, p95 2796 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
