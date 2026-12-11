# Run structure-512-64-e5_large-hybrid

Stage all-questions. Chunk configuration structure-512-64, embedding e5_large, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.367 | 0.533 | 0.633 | 0.725 | 0.456 | 0.532 | 0.650 |
| administrative_processes (14) | 0.357 | 0.643 | 0.714 | 0.786 | 0.503 | 0.572 | 0.714 |
| courses (16) | 0.219 | 0.438 | 0.563 | 0.656 | 0.316 | 0.431 | 0.563 |
| deadlines (16) | 0.375 | 0.438 | 0.563 | 0.625 | 0.434 | 0.480 | 0.625 |
| requirements (14) | 0.536 | 0.643 | 0.714 | 0.857 | 0.592 | 0.667 | 0.714 |
| both-language (24) | 0.479 | 0.750 | 0.875 | 0.958 | 0.613 | 0.704 | 0.875 |
| one-language (36) | 0.292 | 0.389 | 0.472 | 0.569 | 0.350 | 0.417 | 0.500 |
| other-language-only (18) | 0.000 | 0.056 | 0.167 | 0.278 | 0.071 | 0.119 | 0.222 |
| hu questions (30) | 0.517 | 0.733 | 0.800 | 0.917 | 0.611 | 0.701 | 0.800 |
| en questions (30) | 0.217 | 0.333 | 0.467 | 0.533 | 0.300 | 0.362 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 34, other language 4, both 0, none 22; in the first five ranked chunks same language 34, other language 3, both 0, none 23.

Retrieval latency of the accuracy run: median 2259 ms, interquartile range 1879 to 2517 ms, p95 3929 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1895 ms, interquartile range 1488 to 2091 ms, p95 3528 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
