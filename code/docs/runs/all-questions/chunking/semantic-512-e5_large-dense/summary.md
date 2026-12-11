# Run semantic-512-e5_large-dense

Stage all-questions. Chunk configuration semantic-512, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.394 | 0.567 | 0.600 | 0.692 | 0.483 | 0.540 | 0.758 |
| administrative_processes (14) | 0.429 | 0.643 | 0.786 | 0.857 | 0.565 | 0.635 | 0.857 |
| courses (16) | 0.250 | 0.313 | 0.313 | 0.469 | 0.298 | 0.341 | 0.656 |
| deadlines (16) | 0.313 | 0.563 | 0.563 | 0.563 | 0.427 | 0.462 | 0.625 |
| requirements (14) | 0.619 | 0.786 | 0.786 | 0.929 | 0.679 | 0.763 | 0.929 |
| both-language (24) | 0.569 | 0.833 | 0.917 | 1.000 | 0.691 | 0.780 | 1.000 |
| one-language (36) | 0.278 | 0.389 | 0.389 | 0.486 | 0.345 | 0.381 | 0.597 |
| other-language-only (18) | 0.111 | 0.167 | 0.167 | 0.222 | 0.148 | 0.166 | 0.389 |
| hu questions (30) | 0.489 | 0.700 | 0.733 | 0.850 | 0.588 | 0.664 | 0.883 |
| en questions (30) | 0.300 | 0.433 | 0.467 | 0.533 | 0.379 | 0.417 | 0.633 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 38, other language 7, both 0, none 15; in the first five ranked chunks same language 28, other language 3, both 5, none 24.

Retrieval latency of the accuracy run: median 2172 ms, interquartile range 1779 to 2382 ms, p95 2815 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1820 ms, interquartile range 1460 to 2044 ms, p95 2452 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
