# Run fixed-256-64-e5_large-bm25

Stage stage1. Chunk configuration fixed-256-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.274 | 0.385 | 0.427 | 0.521 | 0.330 | 0.386 | 0.521 |
| administrative_processes (12) | 0.333 | 0.417 | 0.417 | 0.667 | 0.409 | 0.467 | 0.667 |
| courses (12) | 0.167 | 0.292 | 0.375 | 0.417 | 0.226 | 0.278 | 0.417 |
| deadlines (12) | 0.167 | 0.250 | 0.333 | 0.417 | 0.225 | 0.270 | 0.417 |
| requirements (12) | 0.431 | 0.583 | 0.583 | 0.583 | 0.458 | 0.527 | 0.583 |
| both-language (20) | 0.508 | 0.700 | 0.700 | 0.750 | 0.572 | 0.637 | 0.750 |
| one-language (28) | 0.107 | 0.161 | 0.232 | 0.357 | 0.157 | 0.206 | 0.357 |
| other-language-only (14) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (24) | 0.319 | 0.438 | 0.521 | 0.708 | 0.388 | 0.477 | 0.708 |
| en questions (24) | 0.229 | 0.333 | 0.333 | 0.333 | 0.271 | 0.295 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 0, both 0, none 23; in the first five ranked chunks same language 20, other language 0, both 0, none 28.

Retrieval latency of the accuracy run: median 2180 ms, interquartile range 1888 to 2312 ms, p95 2600 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1869 ms, interquartile range 1592 to 2003 ms, p95 2217 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
