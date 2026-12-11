# Run fixed-384-0-e5_large-hybrid-rerank

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method hybrid, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.450 | 0.517 | 0.542 | 0.617 | 0.488 | 0.523 | 0.567 |
| administrative_processes (14) | 0.500 | 0.571 | 0.643 | 0.714 | 0.561 | 0.596 | 0.643 |
| courses (16) | 0.313 | 0.375 | 0.406 | 0.500 | 0.334 | 0.389 | 0.438 |
| deadlines (16) | 0.375 | 0.375 | 0.375 | 0.500 | 0.390 | 0.414 | 0.438 |
| requirements (14) | 0.643 | 0.786 | 0.786 | 0.786 | 0.702 | 0.728 | 0.786 |
| both-language (24) | 0.667 | 0.792 | 0.833 | 0.917 | 0.742 | 0.786 | 0.875 |
| one-language (36) | 0.306 | 0.333 | 0.347 | 0.417 | 0.318 | 0.348 | 0.361 |
| other-language-only (18) | 0.111 | 0.111 | 0.111 | 0.111 | 0.111 | 0.111 | 0.111 |
| hu questions (30) | 0.567 | 0.633 | 0.650 | 0.800 | 0.606 | 0.659 | 0.700 |
| en questions (30) | 0.333 | 0.400 | 0.433 | 0.433 | 0.369 | 0.388 | 0.433 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 2, both 1, none 27; in the first five ranked chunks same language 28, other language 2, both 2, none 28.

Retrieval latency of the accuracy run: median 2930 ms, interquartile range 2456 to 3312 ms, p95 5535 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1836 ms, interquartile range 1489 to 2160 ms, p95 3385 ms; reranking median 617 ms, interquartile range 556 to 713 ms, p95 1200 ms.
