# Run semantic-512-e5_large-hybrid-k5

Stage k-sweep. Chunk configuration semantic-512, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.368 | 0.625 | 0.667 | 0.667 | 0.479 | 0.534 | 0.708 |
| administrative_processes (12) | 0.500 | 0.583 | 0.750 | 0.750 | 0.583 | 0.624 | 0.750 |
| courses (12) | 0.167 | 0.583 | 0.583 | 0.583 | 0.333 | 0.397 | 0.583 |
| deadlines (12) | 0.250 | 0.500 | 0.500 | 0.500 | 0.361 | 0.397 | 0.583 |
| requirements (12) | 0.556 | 0.833 | 0.833 | 0.833 | 0.639 | 0.716 | 0.917 |
| both-language (20) | 0.533 | 0.850 | 0.950 | 0.950 | 0.675 | 0.761 | 0.950 |
| one-language (28) | 0.250 | 0.464 | 0.464 | 0.464 | 0.339 | 0.371 | 0.536 |
| other-language-only (14) | 0.000 | 0.143 | 0.143 | 0.143 | 0.060 | 0.081 | 0.286 |
| hu questions (24) | 0.486 | 0.792 | 0.875 | 0.875 | 0.618 | 0.697 | 0.875 |
| en questions (24) | 0.250 | 0.458 | 0.458 | 0.458 | 0.340 | 0.371 | 0.542 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 4, both 0, none 14; in the first five ranked chunks same language 29, other language 2, both 1, none 16.

Retrieval latency of the accuracy run: median 2111 ms, interquartile range 1841 to 2408 ms, p95 6059 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1542 ms, interquartile range 1394 to 1867 ms, p95 5655 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
