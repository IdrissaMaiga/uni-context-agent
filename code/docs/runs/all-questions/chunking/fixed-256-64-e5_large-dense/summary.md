# Run fixed-256-64-e5_large-dense

Stage all-questions. Chunk configuration fixed-256-64, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.403 | 0.525 | 0.592 | 0.700 | 0.481 | 0.541 | 0.700 |
| administrative_processes (14) | 0.429 | 0.643 | 0.714 | 0.786 | 0.560 | 0.615 | 0.786 |
| courses (16) | 0.438 | 0.469 | 0.531 | 0.688 | 0.480 | 0.530 | 0.688 |
| deadlines (16) | 0.250 | 0.375 | 0.500 | 0.563 | 0.350 | 0.401 | 0.563 |
| requirements (14) | 0.512 | 0.643 | 0.643 | 0.786 | 0.553 | 0.639 | 0.786 |
| both-language (24) | 0.549 | 0.792 | 0.833 | 0.917 | 0.664 | 0.744 | 0.917 |
| one-language (36) | 0.306 | 0.347 | 0.431 | 0.556 | 0.359 | 0.405 | 0.556 |
| other-language-only (18) | 0.167 | 0.167 | 0.222 | 0.389 | 0.200 | 0.241 | 0.389 |
| hu questions (30) | 0.489 | 0.617 | 0.683 | 0.800 | 0.569 | 0.634 | 0.800 |
| en questions (30) | 0.317 | 0.433 | 0.500 | 0.600 | 0.393 | 0.448 | 0.600 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 35, other language 7, both 0, none 18; in the first five ranked chunks same language 31, other language 4, both 0, none 25.

Retrieval latency of the accuracy run: median 2182 ms, interquartile range 1882 to 2404 ms, p95 4026 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1853 ms, interquartile range 1576 to 2059 ms, p95 3712 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
