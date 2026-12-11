# Run semantic-512-qwen3_4b-dense

Stage all-questions. Chunk configuration semantic-512, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.561 | 0.778 | 0.850 | 0.900 | 0.673 | 0.736 | 0.900 |
| administrative_processes (14) | 0.643 | 0.929 | 1.000 | 1.000 | 0.792 | 0.845 | 1.000 |
| courses (16) | 0.438 | 0.750 | 0.813 | 0.875 | 0.593 | 0.662 | 0.875 |
| deadlines (16) | 0.313 | 0.563 | 0.688 | 0.750 | 0.466 | 0.535 | 0.750 |
| requirements (14) | 0.905 | 0.905 | 0.929 | 1.000 | 0.883 | 0.939 | 1.000 |
| both-language (24) | 0.861 | 0.944 | 0.958 | 1.000 | 0.883 | 0.928 | 1.000 |
| one-language (36) | 0.361 | 0.667 | 0.778 | 0.833 | 0.533 | 0.607 | 0.833 |
| other-language-only (18) | 0.333 | 0.611 | 0.778 | 0.833 | 0.511 | 0.590 | 0.833 |
| hu questions (30) | 0.622 | 0.822 | 0.867 | 0.900 | 0.706 | 0.767 | 0.900 |
| en questions (30) | 0.500 | 0.733 | 0.833 | 0.900 | 0.640 | 0.704 | 0.900 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 15, both 2, none 6; in the first five ranked chunks same language 26, other language 14, both 11, none 9.

Retrieval latency of the accuracy run: median 2413 ms, interquartile range 1834 to 3139 ms, p95 4736 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1997 ms, interquartile range 1452 to 2693 ms, p95 3719 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
