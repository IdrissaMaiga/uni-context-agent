# Run fixed-256-64-qwen3_4b-dense

Stage all-questions. Chunk configuration fixed-256-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.461 | 0.667 | 0.792 | 0.867 | 0.570 | 0.654 | 0.883 |
| administrative_processes (14) | 0.571 | 0.857 | 0.929 | 0.929 | 0.717 | 0.770 | 1.000 |
| courses (16) | 0.469 | 0.563 | 0.781 | 0.938 | 0.553 | 0.662 | 0.938 |
| deadlines (16) | 0.250 | 0.500 | 0.688 | 0.688 | 0.398 | 0.469 | 0.688 |
| requirements (14) | 0.583 | 0.786 | 0.786 | 0.929 | 0.638 | 0.738 | 0.929 |
| both-language (24) | 0.590 | 0.917 | 0.917 | 0.958 | 0.715 | 0.795 | 1.000 |
| one-language (36) | 0.375 | 0.500 | 0.708 | 0.806 | 0.473 | 0.560 | 0.806 |
| other-language-only (18) | 0.417 | 0.500 | 0.778 | 0.778 | 0.484 | 0.569 | 0.778 |
| hu questions (30) | 0.422 | 0.633 | 0.717 | 0.867 | 0.543 | 0.630 | 0.900 |
| en questions (30) | 0.500 | 0.700 | 0.867 | 0.867 | 0.596 | 0.678 | 0.867 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 14, both 2, none 7; in the first five ranked chunks same language 27, other language 14, both 6, none 13.

Retrieval latency of the accuracy run: median 1659 ms, interquartile range 1496 to 1923 ms, p95 2479 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1277 ms, interquartile range 1160 to 1511 ms, p95 2075 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
