# Run fixed-384-0-bge_m3-dense

Stage all-questions. Chunk configuration fixed-384-0, embedding bge_m3, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.342 | 0.525 | 0.633 | 0.675 | 0.450 | 0.510 | 0.650 |
| administrative_processes (14) | 0.429 | 0.714 | 0.786 | 0.857 | 0.577 | 0.646 | 0.786 |
| courses (16) | 0.375 | 0.375 | 0.375 | 0.406 | 0.375 | 0.384 | 0.375 |
| deadlines (16) | 0.063 | 0.250 | 0.563 | 0.625 | 0.228 | 0.324 | 0.625 |
| requirements (14) | 0.536 | 0.821 | 0.857 | 0.857 | 0.661 | 0.731 | 0.857 |
| both-language (24) | 0.479 | 0.854 | 0.917 | 1.000 | 0.674 | 0.767 | 0.958 |
| one-language (36) | 0.250 | 0.306 | 0.444 | 0.458 | 0.300 | 0.339 | 0.444 |
| other-language-only (18) | 0.222 | 0.278 | 0.444 | 0.444 | 0.280 | 0.319 | 0.444 |
| hu questions (30) | 0.333 | 0.533 | 0.600 | 0.683 | 0.448 | 0.507 | 0.633 |
| en questions (30) | 0.350 | 0.517 | 0.667 | 0.667 | 0.451 | 0.514 | 0.667 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 9, both 0, none 21; in the first five ranked chunks same language 21, other language 9, both 8, none 22.

Retrieval latency of the accuracy run: median 1473 ms, interquartile range 1323 to 1743 ms, p95 3905 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1123 ms, interquartile range 981 to 1313 ms, p95 3288 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
