# Run fixed-256-64-e5_large-hybrid-k5

Stage k-sweep. Chunk configuration fixed-256-64, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 10055981087a.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.125 | 0.250 | 0.417 | 0.583 | 0.213 | 0.316 | 0.583 |
| administrative_processes (2) | 0.500 | 0.500 | 0.500 | 1.000 | 0.583 | 0.678 | 1.000 |
| courses (4) | 0.125 | 0.250 | 0.250 | 0.250 | 0.125 | 0.204 | 0.250 |
| deadlines (4) | 0.000 | 0.250 | 0.500 | 0.750 | 0.161 | 0.297 | 0.750 |
| requirements (2) | 0.000 | 0.000 | 0.500 | 0.500 | 0.125 | 0.215 | 0.500 |
| both-language (4) | 0.250 | 0.250 | 0.500 | 0.750 | 0.354 | 0.447 | 0.750 |
| one-language (8) | 0.063 | 0.250 | 0.375 | 0.500 | 0.143 | 0.250 | 0.500 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.250 | 0.028 | 0.075 | 0.250 |
| hu questions (6) | 0.083 | 0.333 | 0.500 | 0.667 | 0.200 | 0.343 | 0.667 |
| en questions (6) | 0.167 | 0.167 | 0.333 | 0.500 | 0.227 | 0.289 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 1, both 0, none 5; in the first five ranked chunks same language 5, other language 0, both 0, none 7.

Retrieval latency of the accuracy run: median 2325 ms, interquartile range 2176 to 2688 ms, p95 3072 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1959 ms, interquartile range 1799 to 2210 ms, p95 2513 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
