# Run semantic-512-e5_large-hybrid-k60

Stage all-questions. Chunk configuration semantic-512, embedding e5_large, method hybrid, reranking off, k = 60, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.311 | 0.492 | 0.575 | 0.667 | 0.409 | 0.476 | 0.700 |
| administrative_processes (14) | 0.429 | 0.571 | 0.714 | 0.786 | 0.536 | 0.596 | 0.786 |
| courses (16) | 0.125 | 0.344 | 0.469 | 0.563 | 0.236 | 0.318 | 0.563 |
| deadlines (16) | 0.250 | 0.438 | 0.438 | 0.625 | 0.359 | 0.422 | 0.625 |
| requirements (14) | 0.476 | 0.643 | 0.714 | 0.714 | 0.538 | 0.600 | 0.857 |
| both-language (24) | 0.444 | 0.667 | 0.792 | 0.875 | 0.562 | 0.648 | 0.917 |
| one-language (36) | 0.222 | 0.375 | 0.431 | 0.528 | 0.307 | 0.362 | 0.556 |
| other-language-only (18) | 0.000 | 0.056 | 0.111 | 0.222 | 0.049 | 0.089 | 0.278 |
| hu questions (30) | 0.422 | 0.650 | 0.717 | 0.833 | 0.530 | 0.613 | 0.867 |
| en questions (30) | 0.200 | 0.333 | 0.433 | 0.500 | 0.289 | 0.339 | 0.533 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 5, both 0, none 18; in the first five ranked chunks same language 32, other language 2, both 0, none 26.

Retrieval latency of the accuracy run: median 2176 ms, interquartile range 1740 to 2689 ms, p95 6180 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1683 ms, interquartile range 1392 to 2151 ms, p95 5331 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
