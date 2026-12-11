# Run fixed-384-0-bge_m3-dense

Stage bge-m3-deepinfra. Chunk configuration fixed-384-0, embedding bge_m3, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.250 | 0.333 | 0.500 | 0.542 | 0.325 | 0.379 | 0.500 |
| administrative_processes (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (4) | 0.000 | 0.000 | 0.000 | 0.125 | 0.000 | 0.036 | 0.000 |
| deadlines (4) | 0.000 | 0.000 | 0.500 | 0.500 | 0.100 | 0.193 | 0.500 |
| requirements (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| both-language (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.875 | 0.908 | 1.000 |
| one-language (8) | 0.000 | 0.000 | 0.250 | 0.313 | 0.050 | 0.115 | 0.250 |
| other-language-only (4) | 0.000 | 0.000 | 0.250 | 0.250 | 0.050 | 0.097 | 0.250 |
| hu questions (6) | 0.167 | 0.333 | 0.500 | 0.583 | 0.283 | 0.360 | 0.500 |
| en questions (6) | 0.333 | 0.333 | 0.500 | 0.500 | 0.367 | 0.398 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 5, other language 1, both 0, none 6; in the first five ranked chunks same language 3, other language 1, both 2, none 6.

Retrieval latency of the accuracy run: median 1627 ms, interquartile range 1471 to 3337 ms, p95 5673 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1273 ms, interquartile range 1096 to 2787 ms, p95 5166 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
