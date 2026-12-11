# Run structure-512-64-e5_large-dense

Stage all-questions. Chunk configuration structure-512-64, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.417 | 0.600 | 0.667 | 0.700 | 0.508 | 0.560 | 0.683 |
| administrative_processes (14) | 0.286 | 0.643 | 0.786 | 0.786 | 0.485 | 0.560 | 0.786 |
| courses (16) | 0.375 | 0.500 | 0.500 | 0.625 | 0.411 | 0.480 | 0.563 |
| deadlines (16) | 0.375 | 0.563 | 0.625 | 0.625 | 0.464 | 0.504 | 0.625 |
| requirements (14) | 0.643 | 0.714 | 0.786 | 0.786 | 0.693 | 0.716 | 0.786 |
| both-language (24) | 0.458 | 0.792 | 0.958 | 0.958 | 0.649 | 0.726 | 0.958 |
| one-language (36) | 0.389 | 0.472 | 0.472 | 0.528 | 0.414 | 0.450 | 0.500 |
| other-language-only (18) | 0.167 | 0.278 | 0.278 | 0.333 | 0.209 | 0.238 | 0.278 |
| hu questions (30) | 0.533 | 0.700 | 0.767 | 0.800 | 0.614 | 0.670 | 0.800 |
| en questions (30) | 0.300 | 0.500 | 0.567 | 0.600 | 0.402 | 0.450 | 0.567 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 35, other language 5, both 0, none 20; in the first five ranked chunks same language 32, other language 5, both 2, none 21.

Retrieval latency of the accuracy run: median 2175 ms, interquartile range 1862 to 2460 ms, p95 2936 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1817 ms, interquartile range 1506 to 2072 ms, p95 2569 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
