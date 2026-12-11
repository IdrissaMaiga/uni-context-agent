# Run fixed-256-64-e5_large-hybrid-k60

Stage all-questions. Chunk configuration fixed-256-64, embedding e5_large, method hybrid, reranking off, k = 60, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.344 | 0.475 | 0.542 | 0.633 | 0.416 | 0.480 | 0.633 |
| administrative_processes (14) | 0.500 | 0.571 | 0.571 | 0.714 | 0.553 | 0.590 | 0.714 |
| courses (16) | 0.219 | 0.406 | 0.469 | 0.625 | 0.301 | 0.394 | 0.625 |
| deadlines (16) | 0.250 | 0.438 | 0.500 | 0.500 | 0.359 | 0.395 | 0.500 |
| requirements (14) | 0.440 | 0.500 | 0.643 | 0.714 | 0.474 | 0.563 | 0.714 |
| both-language (24) | 0.590 | 0.667 | 0.750 | 0.875 | 0.641 | 0.714 | 0.875 |
| one-language (36) | 0.181 | 0.347 | 0.403 | 0.472 | 0.266 | 0.323 | 0.472 |
| other-language-only (18) | 0.000 | 0.056 | 0.056 | 0.167 | 0.036 | 0.066 | 0.167 |
| hu questions (30) | 0.439 | 0.617 | 0.717 | 0.833 | 0.535 | 0.624 | 0.833 |
| en questions (30) | 0.250 | 0.333 | 0.367 | 0.433 | 0.296 | 0.336 | 0.433 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 35, other language 3, both 0, none 22; in the first five ranked chunks same language 31, other language 1, both 0, none 28.

Retrieval latency of the accuracy run: median 2113 ms, interquartile range 1831 to 2521 ms, p95 3047 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1602 ms, interquartile range 1345 to 1969 ms, p95 2557 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
