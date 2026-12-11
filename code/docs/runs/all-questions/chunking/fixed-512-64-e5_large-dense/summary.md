# Run fixed-512-64-e5_large-dense

Stage all-questions. Chunk configuration fixed-512-64, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.458 | 0.608 | 0.683 | 0.767 | 0.544 | 0.602 | 0.700 |
| administrative_processes (14) | 0.429 | 0.643 | 0.786 | 0.786 | 0.564 | 0.619 | 0.786 |
| courses (16) | 0.438 | 0.563 | 0.625 | 0.688 | 0.516 | 0.557 | 0.625 |
| deadlines (16) | 0.375 | 0.500 | 0.500 | 0.688 | 0.451 | 0.506 | 0.563 |
| requirements (14) | 0.607 | 0.750 | 0.857 | 0.929 | 0.663 | 0.747 | 0.857 |
| both-language (24) | 0.604 | 0.854 | 0.958 | 0.958 | 0.715 | 0.787 | 0.958 |
| one-language (36) | 0.361 | 0.444 | 0.500 | 0.639 | 0.431 | 0.479 | 0.528 |
| other-language-only (18) | 0.167 | 0.222 | 0.278 | 0.444 | 0.230 | 0.279 | 0.278 |
| hu questions (30) | 0.533 | 0.733 | 0.833 | 0.900 | 0.648 | 0.709 | 0.867 |
| en questions (30) | 0.383 | 0.483 | 0.533 | 0.633 | 0.441 | 0.496 | 0.533 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 5, both 0, none 18; in the first five ranked chunks same language 35, other language 5, both 1, none 19.

Retrieval latency of the accuracy run: median 2159 ms, interquartile range 2025 to 2467 ms, p95 3014 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1775 ms, interquartile range 1530 to 2098 ms, p95 2610 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
