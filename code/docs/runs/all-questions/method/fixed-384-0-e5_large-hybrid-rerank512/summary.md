# Run fixed-384-0-e5_large-hybrid-rerank512

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method hybrid, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 68ba50aa0310 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.512 | 0.592 | 0.608 | 0.617 | 0.523 | 0.572 | 0.617 |
| administrative_processes (14) | 0.625 | 0.714 | 0.714 | 0.714 | 0.643 | 0.681 | 0.714 |
| courses (16) | 0.406 | 0.469 | 0.469 | 0.500 | 0.354 | 0.457 | 0.500 |
| deadlines (16) | 0.375 | 0.438 | 0.500 | 0.500 | 0.419 | 0.439 | 0.500 |
| requirements (14) | 0.679 | 0.786 | 0.786 | 0.786 | 0.714 | 0.746 | 0.786 |
| both-language (24) | 0.760 | 0.917 | 0.917 | 0.917 | 0.813 | 0.859 | 0.917 |
| one-language (36) | 0.347 | 0.375 | 0.403 | 0.417 | 0.330 | 0.380 | 0.417 |
| other-language-only (18) | 0.111 | 0.111 | 0.111 | 0.111 | 0.111 | 0.111 | 0.111 |
| hu questions (30) | 0.675 | 0.750 | 0.783 | 0.800 | 0.662 | 0.741 | 0.800 |
| en questions (30) | 0.350 | 0.433 | 0.433 | 0.433 | 0.383 | 0.403 | 0.433 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 34, other language 2, both 0, none 24; in the first five ranked chunks same language 31, other language 2, both 2, none 25.

Retrieval latency of the accuracy run: median 2400 ms, interquartile range 2170 to 2751 ms, p95 5341 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1346 ms, interquartile range 1147 to 1653 ms, p95 3616 ms; reranking median 655 ms, interquartile range 604 to 708 ms, p95 915 ms.
