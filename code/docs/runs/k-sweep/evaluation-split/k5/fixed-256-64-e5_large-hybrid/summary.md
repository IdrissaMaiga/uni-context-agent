# Run fixed-256-64-e5_large-hybrid-k5

Stage k-sweep. Chunk configuration fixed-256-64, embedding e5_large, method hybrid, reranking off, k = 5, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.420 | 0.563 | 0.615 | 0.667 | 0.491 | 0.544 | 0.688 |
| administrative_processes (12) | 0.500 | 0.583 | 0.583 | 0.667 | 0.552 | 0.579 | 0.750 |
| courses (12) | 0.250 | 0.583 | 0.708 | 0.750 | 0.420 | 0.505 | 0.750 |
| deadlines (12) | 0.417 | 0.417 | 0.500 | 0.500 | 0.438 | 0.453 | 0.500 |
| requirements (12) | 0.514 | 0.667 | 0.667 | 0.750 | 0.556 | 0.640 | 0.750 |
| both-language (20) | 0.658 | 0.800 | 0.800 | 0.900 | 0.715 | 0.781 | 0.950 |
| one-language (28) | 0.250 | 0.393 | 0.482 | 0.500 | 0.332 | 0.375 | 0.500 |
| other-language-only (14) | 0.000 | 0.214 | 0.214 | 0.214 | 0.083 | 0.116 | 0.214 |
| hu questions (24) | 0.569 | 0.667 | 0.771 | 0.833 | 0.635 | 0.695 | 0.833 |
| en questions (24) | 0.271 | 0.458 | 0.458 | 0.500 | 0.347 | 0.393 | 0.542 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 3, both 0, none 15; in the first five ranked chunks same language 26, other language 3, both 0, none 19.

Retrieval latency of the accuracy run: median 2139 ms, interquartile range 1680 to 2679 ms, p95 4396 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1600 ms, interquartile range 1285 to 2119 ms, p95 3685 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
