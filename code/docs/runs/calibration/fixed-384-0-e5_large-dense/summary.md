# Run fixed-384-0-e5_large-dense

Stage calibration. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 043fbc74075e with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.083 | 0.333 | 0.458 | 0.583 | 0.215 | 0.313 | 0.542 |
| administrative_processes (2) | 0.000 | 1.000 | 1.000 | 1.000 | 0.417 | 0.565 | 1.000 |
| courses (4) | 0.000 | 0.000 | 0.125 | 0.250 | 0.000 | 0.086 | 0.125 |
| deadlines (4) | 0.000 | 0.250 | 0.250 | 0.500 | 0.125 | 0.214 | 0.500 |
| requirements (2) | 0.500 | 0.500 | 1.000 | 1.000 | 0.625 | 0.715 | 1.000 |
| both-language (4) | 0.250 | 0.750 | 1.000 | 1.000 | 0.521 | 0.640 | 1.000 |
| one-language (8) | 0.000 | 0.125 | 0.188 | 0.375 | 0.063 | 0.150 | 0.313 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (6) | 0.000 | 0.333 | 0.583 | 0.833 | 0.181 | 0.355 | 0.750 |
| en questions (6) | 0.167 | 0.333 | 0.333 | 0.333 | 0.250 | 0.272 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 0, both 0, none 6; in the first five ranked chunks same language 5, other language 0, both 0, none 7.

Retrieval latency of the accuracy run: median 2926 ms, interquartile range 2237 to 3179 ms, p95 3802 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2581 ms, interquartile range 1921 to 2815 ms, p95 3400 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
