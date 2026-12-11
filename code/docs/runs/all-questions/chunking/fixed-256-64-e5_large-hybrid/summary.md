# Run fixed-256-64-e5_large-hybrid

Stage all-questions. Chunk configuration fixed-256-64, embedding e5_large, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.344 | 0.508 | 0.558 | 0.650 | 0.430 | 0.495 | 0.667 |
| administrative_processes (14) | 0.500 | 0.571 | 0.571 | 0.714 | 0.554 | 0.590 | 0.786 |
| courses (16) | 0.219 | 0.469 | 0.531 | 0.625 | 0.334 | 0.421 | 0.625 |
| deadlines (16) | 0.250 | 0.438 | 0.500 | 0.500 | 0.359 | 0.395 | 0.500 |
| requirements (14) | 0.440 | 0.571 | 0.643 | 0.786 | 0.498 | 0.597 | 0.786 |
| both-language (24) | 0.590 | 0.708 | 0.750 | 0.917 | 0.655 | 0.734 | 0.958 |
| one-language (36) | 0.181 | 0.375 | 0.431 | 0.472 | 0.280 | 0.335 | 0.472 |
| other-language-only (18) | 0.000 | 0.056 | 0.111 | 0.167 | 0.048 | 0.076 | 0.167 |
| hu questions (30) | 0.439 | 0.683 | 0.717 | 0.833 | 0.553 | 0.638 | 0.833 |
| en questions (30) | 0.250 | 0.333 | 0.400 | 0.467 | 0.308 | 0.352 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 3, both 0, none 20; in the first five ranked chunks same language 31, other language 2, both 0, none 27.

Retrieval latency of the accuracy run: median 2071 ms, interquartile range 1825 to 2299 ms, p95 2678 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1748 ms, interquartile range 1426 to 1945 ms, p95 2206 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
