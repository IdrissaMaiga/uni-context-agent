# Run fixed-256-64-e5_large-hybrid

Stage stage1. Chunk configuration fixed-256-64, embedding e5_large, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.399 | 0.573 | 0.594 | 0.667 | 0.481 | 0.537 | 0.688 |
| administrative_processes (12) | 0.500 | 0.583 | 0.583 | 0.667 | 0.554 | 0.580 | 0.750 |
| courses (12) | 0.250 | 0.542 | 0.625 | 0.750 | 0.404 | 0.493 | 0.750 |
| deadlines (12) | 0.333 | 0.500 | 0.500 | 0.500 | 0.417 | 0.438 | 0.500 |
| requirements (12) | 0.514 | 0.667 | 0.667 | 0.750 | 0.551 | 0.635 | 0.750 |
| both-language (20) | 0.658 | 0.800 | 0.800 | 0.900 | 0.713 | 0.779 | 0.950 |
| one-language (28) | 0.214 | 0.411 | 0.446 | 0.500 | 0.316 | 0.364 | 0.500 |
| other-language-only (14) | 0.000 | 0.071 | 0.143 | 0.214 | 0.062 | 0.098 | 0.214 |
| hu questions (24) | 0.528 | 0.771 | 0.771 | 0.833 | 0.630 | 0.694 | 0.833 |
| en questions (24) | 0.271 | 0.375 | 0.417 | 0.500 | 0.332 | 0.380 | 0.542 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 3, both 0, none 15; in the first five ranked chunks same language 26, other language 2, both 0, none 20.

Retrieval latency of the accuracy run: median 2180 ms, interquartile range 1950 to 2349 ms, p95 2621 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1822 ms, interquartile range 1539 to 1986 ms, p95 2199 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
