# Run fixed-384-0-e5_large-bm25

Stage stage3. Chunk configuration fixed-384-0, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.240 | 0.406 | 0.479 | 0.552 | 0.335 | 0.395 | 0.542 |
| administrative_processes (12) | 0.333 | 0.417 | 0.500 | 0.667 | 0.416 | 0.474 | 0.667 |
| courses (12) | 0.083 | 0.208 | 0.333 | 0.375 | 0.154 | 0.223 | 0.333 |
| deadlines (12) | 0.083 | 0.417 | 0.500 | 0.500 | 0.257 | 0.319 | 0.500 |
| requirements (12) | 0.458 | 0.583 | 0.583 | 0.667 | 0.512 | 0.565 | 0.667 |
| both-language (20) | 0.475 | 0.750 | 0.800 | 0.800 | 0.610 | 0.668 | 0.800 |
| one-language (28) | 0.071 | 0.161 | 0.250 | 0.375 | 0.138 | 0.200 | 0.357 |
| other-language-only (14) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (24) | 0.292 | 0.479 | 0.625 | 0.771 | 0.419 | 0.511 | 0.750 |
| en questions (24) | 0.188 | 0.333 | 0.333 | 0.333 | 0.250 | 0.280 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 0, both 0, none 23; in the first five ranked chunks same language 22, other language 0, both 0, none 26.

Retrieval latency of the accuracy run: median 2187 ms, interquartile range 1912 to 2350 ms, p95 2724 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1823 ms, interquartile range 1611 to 1991 ms, p95 2330 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
