# Run semantic-512-qwen3_4b-dense-rerank512

Stage all-questions. Chunk configuration semantic-512, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.761 | 0.900 | 0.900 | 0.900 | 0.819 | 0.846 | 0.900 |
| administrative_processes (14) | 0.929 | 1.000 | 1.000 | 1.000 | 0.964 | 0.974 | 1.000 |
| courses (16) | 0.688 | 0.875 | 0.875 | 0.875 | 0.781 | 0.806 | 0.875 |
| deadlines (16) | 0.625 | 0.750 | 0.750 | 0.750 | 0.688 | 0.704 | 0.750 |
| requirements (14) | 0.833 | 1.000 | 1.000 | 1.000 | 0.869 | 0.926 | 1.000 |
| both-language (24) | 0.944 | 1.000 | 1.000 | 1.000 | 0.951 | 0.978 | 1.000 |
| one-language (36) | 0.639 | 0.833 | 0.833 | 0.833 | 0.731 | 0.758 | 0.833 |
| other-language-only (18) | 0.611 | 0.833 | 0.833 | 0.833 | 0.713 | 0.744 | 0.833 |
| hu questions (30) | 0.789 | 0.900 | 0.900 | 0.900 | 0.828 | 0.858 | 0.900 |
| en questions (30) | 0.733 | 0.900 | 0.900 | 0.900 | 0.811 | 0.834 | 0.900 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 33, other language 15, both 6, none 6; in the first five ranked chunks same language 24, other language 15, both 15, none 6.

Retrieval latency of the accuracy run: median 2633 ms, interquartile range 2350 to 2983 ms, p95 4076 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1507 ms, interquartile range 1285 to 1857 ms, p95 2830 ms; reranking median 647 ms, interquartile range 559 to 767 ms, p95 1021 ms.
