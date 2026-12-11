# Run semantic-512-e5_large-hybrid-k20

Stage k-sweep. Chunk configuration semantic-512, embedding e5_large, method hybrid, reranking off, k = 20, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 10055981087a.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.083 | 0.333 | 0.500 | 0.667 | 0.245 | 0.346 | 0.667 |
| administrative_processes (2) | 0.000 | 0.500 | 1.000 | 1.000 | 0.292 | 0.465 | 1.000 |
| courses (4) | 0.000 | 0.000 | 0.250 | 0.500 | 0.090 | 0.183 | 0.500 |
| deadlines (4) | 0.250 | 0.500 | 0.500 | 0.750 | 0.417 | 0.497 | 0.750 |
| requirements (2) | 0.000 | 0.500 | 0.500 | 0.500 | 0.167 | 0.250 | 0.500 |
| both-language (4) | 0.000 | 0.500 | 0.750 | 0.750 | 0.229 | 0.358 | 0.750 |
| one-language (8) | 0.125 | 0.250 | 0.375 | 0.625 | 0.253 | 0.340 | 0.625 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.250 | 0.042 | 0.089 | 0.250 |
| hu questions (6) | 0.167 | 0.500 | 0.667 | 0.833 | 0.366 | 0.477 | 0.833 |
| en questions (6) | 0.000 | 0.167 | 0.333 | 0.500 | 0.125 | 0.214 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 7, other language 1, both 0, none 4; in the first five ranked chunks same language 6, other language 0, both 0, none 6.

Retrieval latency of the accuracy run: median 2535 ms, interquartile range 2210 to 2925 ms, p95 3172 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2135 ms, interquartile range 1855 to 2533 ms, p95 2826 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
