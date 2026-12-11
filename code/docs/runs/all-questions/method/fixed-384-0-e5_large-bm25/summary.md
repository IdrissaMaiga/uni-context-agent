# Run fixed-384-0-e5_large-bm25

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.225 | 0.392 | 0.450 | 0.542 | 0.310 | 0.377 | 0.500 |
| administrative_processes (14) | 0.357 | 0.429 | 0.500 | 0.714 | 0.435 | 0.498 | 0.643 |
| courses (16) | 0.063 | 0.219 | 0.313 | 0.344 | 0.116 | 0.202 | 0.313 |
| deadlines (16) | 0.125 | 0.375 | 0.438 | 0.500 | 0.262 | 0.320 | 0.438 |
| requirements (14) | 0.393 | 0.571 | 0.571 | 0.643 | 0.463 | 0.520 | 0.643 |
| both-language (24) | 0.438 | 0.708 | 0.750 | 0.792 | 0.568 | 0.631 | 0.750 |
| one-language (36) | 0.083 | 0.181 | 0.250 | 0.375 | 0.138 | 0.208 | 0.333 |
| other-language-only (18) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (30) | 0.267 | 0.450 | 0.567 | 0.750 | 0.376 | 0.480 | 0.667 |
| en questions (30) | 0.183 | 0.333 | 0.333 | 0.333 | 0.244 | 0.274 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 0, both 0, none 32; in the first five ranked chunks same language 25, other language 0, both 0, none 35.

Retrieval latency of the accuracy run: median 2120 ms, interquartile range 1805 to 2340 ms, p95 3095 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1768 ms, interquartile range 1446 to 1958 ms, p95 2613 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
