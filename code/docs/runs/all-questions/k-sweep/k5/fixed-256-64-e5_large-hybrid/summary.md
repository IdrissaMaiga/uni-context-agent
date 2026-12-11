# Run fixed-256-64-e5_large-hybrid-k5

Stage all-questions. Chunk configuration fixed-256-64, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.361 | 0.500 | 0.575 | 0.650 | 0.436 | 0.499 | 0.667 |
| administrative_processes (14) | 0.500 | 0.571 | 0.571 | 0.714 | 0.557 | 0.593 | 0.786 |
| courses (16) | 0.219 | 0.500 | 0.594 | 0.625 | 0.346 | 0.430 | 0.625 |
| deadlines (16) | 0.313 | 0.375 | 0.500 | 0.563 | 0.368 | 0.414 | 0.563 |
| requirements (14) | 0.440 | 0.571 | 0.643 | 0.714 | 0.494 | 0.579 | 0.714 |
| both-language (24) | 0.590 | 0.708 | 0.750 | 0.875 | 0.655 | 0.726 | 0.917 |
| one-language (36) | 0.208 | 0.361 | 0.458 | 0.500 | 0.290 | 0.347 | 0.500 |
| other-language-only (18) | 0.000 | 0.167 | 0.167 | 0.222 | 0.071 | 0.107 | 0.222 |
| hu questions (30) | 0.472 | 0.600 | 0.717 | 0.800 | 0.548 | 0.625 | 0.800 |
| en questions (30) | 0.250 | 0.400 | 0.433 | 0.500 | 0.323 | 0.372 | 0.533 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 36, other language 4, both 0, none 20; in the first five ranked chunks same language 31, other language 3, both 0, none 26.

Retrieval latency of the accuracy run: median 2236 ms, interquartile range 1842 to 2705 ms, p95 4382 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1754 ms, interquartile range 1382 to 2173 ms, p95 3452 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
