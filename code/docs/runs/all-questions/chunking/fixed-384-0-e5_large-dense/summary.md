# Run fixed-384-0-e5_large-dense

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.342 | 0.517 | 0.558 | 0.625 | 0.421 | 0.477 | 0.600 |
| administrative_processes (14) | 0.286 | 0.643 | 0.643 | 0.643 | 0.417 | 0.474 | 0.643 |
| courses (16) | 0.313 | 0.313 | 0.344 | 0.469 | 0.319 | 0.362 | 0.375 |
| deadlines (16) | 0.250 | 0.438 | 0.438 | 0.563 | 0.342 | 0.395 | 0.563 |
| requirements (14) | 0.536 | 0.714 | 0.857 | 0.857 | 0.631 | 0.705 | 0.857 |
| both-language (24) | 0.479 | 0.833 | 0.875 | 0.875 | 0.622 | 0.696 | 0.875 |
| one-language (36) | 0.250 | 0.306 | 0.347 | 0.458 | 0.287 | 0.331 | 0.417 |
| other-language-only (18) | 0.111 | 0.111 | 0.167 | 0.278 | 0.138 | 0.170 | 0.222 |
| hu questions (30) | 0.433 | 0.600 | 0.650 | 0.717 | 0.508 | 0.564 | 0.700 |
| en questions (30) | 0.250 | 0.433 | 0.467 | 0.533 | 0.333 | 0.390 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 31, other language 4, both 0, none 25; in the first five ranked chunks same language 28, other language 3, both 2, none 27.

Retrieval latency of the accuracy run: median 2246 ms, interquartile range 2084 to 2526 ms, p95 3213 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1921 ms, interquartile range 1767 to 2201 ms, p95 2910 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
