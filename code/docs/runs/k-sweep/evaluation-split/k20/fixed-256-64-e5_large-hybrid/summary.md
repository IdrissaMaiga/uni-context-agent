# Run fixed-256-64-e5_large-hybrid-k20

Stage k-sweep. Chunk configuration fixed-256-64, embedding e5_large, method hybrid, reranking off, k = 20, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.399 | 0.552 | 0.573 | 0.646 | 0.469 | 0.523 | 0.646 |
| administrative_processes (12) | 0.500 | 0.583 | 0.583 | 0.667 | 0.554 | 0.580 | 0.667 |
| courses (12) | 0.250 | 0.458 | 0.542 | 0.750 | 0.364 | 0.461 | 0.750 |
| deadlines (12) | 0.333 | 0.500 | 0.500 | 0.500 | 0.417 | 0.438 | 0.500 |
| requirements (12) | 0.514 | 0.667 | 0.667 | 0.667 | 0.542 | 0.610 | 0.667 |
| both-language (20) | 0.658 | 0.800 | 0.800 | 0.850 | 0.707 | 0.764 | 0.850 |
| one-language (28) | 0.214 | 0.375 | 0.411 | 0.500 | 0.299 | 0.350 | 0.500 |
| other-language-only (14) | 0.000 | 0.071 | 0.071 | 0.214 | 0.046 | 0.085 | 0.214 |
| hu questions (24) | 0.528 | 0.729 | 0.771 | 0.833 | 0.620 | 0.685 | 0.833 |
| en questions (24) | 0.271 | 0.375 | 0.375 | 0.458 | 0.318 | 0.360 | 0.458 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 3, both 0, none 17; in the first five ranked chunks same language 26, other language 1, both 0, none 21.

Retrieval latency of the accuracy run: median 2012 ms, interquartile range 1781 to 2265 ms, p95 7169 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1576 ms, interquartile range 1260 to 1864 ms, p95 6782 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
