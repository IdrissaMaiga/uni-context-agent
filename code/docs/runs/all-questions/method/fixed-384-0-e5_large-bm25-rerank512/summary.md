# Run fixed-384-0-e5_large-bm25-rerank512

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method bm25, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code fa00b72837d9 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.446 | 0.517 | 0.533 | 0.542 | 0.439 | 0.495 | 0.542 |
| administrative_processes (14) | 0.625 | 0.714 | 0.714 | 0.714 | 0.631 | 0.679 | 0.714 |
| courses (16) | 0.281 | 0.313 | 0.313 | 0.344 | 0.198 | 0.308 | 0.344 |
| deadlines (16) | 0.375 | 0.438 | 0.500 | 0.500 | 0.419 | 0.439 | 0.500 |
| requirements (14) | 0.536 | 0.643 | 0.643 | 0.643 | 0.548 | 0.589 | 0.643 |
| both-language (24) | 0.677 | 0.792 | 0.792 | 0.792 | 0.694 | 0.745 | 0.792 |
| one-language (36) | 0.292 | 0.333 | 0.361 | 0.375 | 0.269 | 0.328 | 0.375 |
| other-language-only (18) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (30) | 0.608 | 0.700 | 0.733 | 0.750 | 0.584 | 0.677 | 0.750 |
| en questions (30) | 0.283 | 0.333 | 0.333 | 0.333 | 0.294 | 0.313 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 31, other language 0, both 0, none 29; in the first five ranked chunks same language 30, other language 0, both 0, none 30.

Retrieval latency of the accuracy run: median 2728 ms, interquartile range 2222 to 3263 ms, p95 13665 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1525 ms, interquartile range 1233 to 2161 ms, p95 12648 ms; reranking median 669 ms, interquartile range 627 to 713 ms, p95 955 ms.
