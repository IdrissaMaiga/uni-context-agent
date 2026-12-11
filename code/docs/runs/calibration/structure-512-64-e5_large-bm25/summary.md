# Run structure-512-64-e5_large-bm25

Stage calibration. Chunk configuration structure-512-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.208 | 0.458 | 0.458 | 0.625 | 0.299 | 0.408 | 0.542 |
| administrative_processes (2) | 0.500 | 0.500 | 0.500 | 1.000 | 0.556 | 0.651 | 0.500 |
| courses (4) | 0.375 | 0.375 | 0.375 | 0.375 | 0.250 | 0.375 | 0.375 |
| deadlines (4) | 0.000 | 0.500 | 0.500 | 0.500 | 0.250 | 0.315 | 0.500 |
| requirements (2) | 0.000 | 0.500 | 0.500 | 1.000 | 0.238 | 0.417 | 1.000 |
| both-language (4) | 0.250 | 0.500 | 0.500 | 1.000 | 0.397 | 0.534 | 0.750 |
| one-language (8) | 0.188 | 0.438 | 0.438 | 0.438 | 0.250 | 0.345 | 0.438 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (6) | 0.250 | 0.583 | 0.583 | 0.917 | 0.376 | 0.566 | 0.750 |
| en questions (6) | 0.167 | 0.333 | 0.333 | 0.333 | 0.222 | 0.250 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 0, both 0, none 6; in the first five ranked chunks same language 5, other language 0, both 0, none 7.

Retrieval latency of the accuracy run: median 2097 ms, interquartile range 1864 to 2310 ms, p95 2718 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 2 ms; dense (query embedding and search) median 1657 ms, interquartile range 1529 to 1874 ms, p95 2396 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
