# Run fixed-512-64-e5_large-hybrid-k5

Stage all-questions. Chunk configuration fixed-512-64, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.442 | 0.642 | 0.692 | 0.733 | 0.530 | 0.584 | 0.692 |
| administrative_processes (14) | 0.643 | 0.643 | 0.714 | 0.786 | 0.673 | 0.699 | 0.714 |
| courses (16) | 0.250 | 0.594 | 0.656 | 0.750 | 0.403 | 0.491 | 0.656 |
| deadlines (16) | 0.438 | 0.500 | 0.563 | 0.563 | 0.474 | 0.496 | 0.563 |
| requirements (14) | 0.464 | 0.857 | 0.857 | 0.857 | 0.595 | 0.675 | 0.857 |
| both-language (24) | 0.604 | 0.875 | 0.917 | 0.958 | 0.712 | 0.781 | 0.917 |
| one-language (36) | 0.333 | 0.486 | 0.542 | 0.583 | 0.408 | 0.452 | 0.542 |
| other-language-only (18) | 0.000 | 0.111 | 0.222 | 0.278 | 0.068 | 0.117 | 0.222 |
| hu questions (30) | 0.600 | 0.850 | 0.883 | 0.933 | 0.713 | 0.770 | 0.883 |
| en questions (30) | 0.283 | 0.433 | 0.500 | 0.533 | 0.346 | 0.397 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 4, both 0, none 19; in the first five ranked chunks same language 37, other language 4, both 0, none 19.

Retrieval latency of the accuracy run: median 2225 ms, interquartile range 1814 to 2531 ms, p95 4649 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1737 ms, interquartile range 1405 to 2053 ms, p95 4083 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
