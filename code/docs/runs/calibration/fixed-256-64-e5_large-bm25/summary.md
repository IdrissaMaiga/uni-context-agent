# Run fixed-256-64-e5_large-bm25

Stage calibration. Chunk configuration fixed-256-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.125 | 0.333 | 0.417 | 0.417 | 0.211 | 0.278 | 0.417 |
| administrative_processes (2) | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 |
| courses (4) | 0.125 | 0.250 | 0.250 | 0.250 | 0.125 | 0.204 | 0.250 |
| deadlines (4) | 0.000 | 0.250 | 0.500 | 0.500 | 0.133 | 0.222 | 0.500 |
| requirements (2) | 0.000 | 0.500 | 0.500 | 0.500 | 0.250 | 0.315 | 0.500 |
| both-language (4) | 0.250 | 0.500 | 0.500 | 0.500 | 0.375 | 0.408 | 0.500 |
| one-language (8) | 0.063 | 0.250 | 0.375 | 0.375 | 0.129 | 0.213 | 0.375 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (6) | 0.083 | 0.333 | 0.500 | 0.500 | 0.172 | 0.284 | 0.500 |
| en questions (6) | 0.167 | 0.333 | 0.333 | 0.333 | 0.250 | 0.272 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 5, other language 0, both 0, none 7; in the first five ranked chunks same language 5, other language 0, both 0, none 7.

Retrieval latency of the accuracy run: median 2218 ms, interquartile range 2043 to 2575 ms, p95 3515 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1752 ms, interquartile range 1501 to 1973 ms, p95 2942 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
