# Run semantic-512-e5_large-hybrid-k60

Stage k-sweep. Chunk configuration semantic-512, embedding e5_large, method hybrid, reranking off, k = 60, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.368 | 0.531 | 0.594 | 0.667 | 0.450 | 0.509 | 0.708 |
| administrative_processes (12) | 0.500 | 0.583 | 0.667 | 0.750 | 0.576 | 0.618 | 0.750 |
| courses (12) | 0.167 | 0.458 | 0.542 | 0.583 | 0.285 | 0.363 | 0.583 |
| deadlines (12) | 0.250 | 0.417 | 0.417 | 0.583 | 0.340 | 0.397 | 0.583 |
| requirements (12) | 0.556 | 0.667 | 0.750 | 0.750 | 0.600 | 0.658 | 0.917 |
| both-language (20) | 0.533 | 0.700 | 0.800 | 0.900 | 0.629 | 0.706 | 0.950 |
| one-language (28) | 0.250 | 0.411 | 0.446 | 0.500 | 0.323 | 0.368 | 0.536 |
| other-language-only (14) | 0.000 | 0.071 | 0.143 | 0.214 | 0.051 | 0.089 | 0.286 |
| hu questions (24) | 0.486 | 0.688 | 0.729 | 0.833 | 0.571 | 0.647 | 0.875 |
| en questions (24) | 0.250 | 0.375 | 0.458 | 0.500 | 0.330 | 0.371 | 0.542 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 4, both 0, none 14; in the first five ranked chunks same language 26, other language 2, both 0, none 20.

Retrieval latency of the accuracy run: median 1900 ms, interquartile range 1666 to 2380 ms, p95 6862 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1536 ms, interquartile range 1223 to 1780 ms, p95 6431 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
