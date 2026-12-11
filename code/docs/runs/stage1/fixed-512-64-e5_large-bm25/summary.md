# Run fixed-512-64-e5_large-bm25

Stage stage1. Chunk configuration fixed-512-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.240 | 0.490 | 0.490 | 0.542 | 0.353 | 0.407 | 0.531 |
| administrative_processes (12) | 0.417 | 0.500 | 0.500 | 0.583 | 0.472 | 0.499 | 0.583 |
| courses (12) | 0.083 | 0.292 | 0.292 | 0.417 | 0.175 | 0.246 | 0.375 |
| deadlines (12) | 0.083 | 0.500 | 0.500 | 0.500 | 0.264 | 0.324 | 0.500 |
| requirements (12) | 0.375 | 0.667 | 0.667 | 0.667 | 0.500 | 0.559 | 0.667 |
| both-language (20) | 0.475 | 0.800 | 0.800 | 0.800 | 0.625 | 0.680 | 0.800 |
| one-language (28) | 0.071 | 0.268 | 0.268 | 0.357 | 0.158 | 0.212 | 0.339 |
| other-language-only (14) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (24) | 0.250 | 0.646 | 0.646 | 0.750 | 0.435 | 0.519 | 0.729 |
| en questions (24) | 0.229 | 0.333 | 0.333 | 0.333 | 0.271 | 0.295 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 0, both 0, none 23; in the first five ranked chunks same language 23, other language 0, both 0, none 25.

Retrieval latency of the accuracy run: median 2287 ms, interquartile range 2127 to 2544 ms, p95 2974 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1951 ms, interquartile range 1799 to 2234 ms, p95 2611 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
