# Run fixed-384-0-qwen3_4b-hybrid

Stage all-questions. Chunk configuration fixed-384-0, embedding qwen3_4b, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.375 | 0.592 | 0.658 | 0.783 | 0.488 | 0.568 | 0.733 |
| administrative_processes (14) | 0.571 | 0.786 | 0.786 | 0.786 | 0.667 | 0.697 | 0.786 |
| courses (16) | 0.188 | 0.531 | 0.656 | 0.750 | 0.359 | 0.479 | 0.750 |
| deadlines (16) | 0.250 | 0.438 | 0.438 | 0.625 | 0.345 | 0.410 | 0.500 |
| requirements (14) | 0.536 | 0.643 | 0.786 | 1.000 | 0.621 | 0.722 | 0.929 |
| both-language (24) | 0.563 | 0.792 | 0.875 | 0.917 | 0.678 | 0.745 | 0.917 |
| one-language (36) | 0.250 | 0.458 | 0.514 | 0.694 | 0.361 | 0.450 | 0.611 |
| other-language-only (18) | 0.111 | 0.278 | 0.306 | 0.556 | 0.221 | 0.306 | 0.444 |
| hu questions (30) | 0.400 | 0.683 | 0.800 | 0.867 | 0.538 | 0.626 | 0.833 |
| en questions (30) | 0.350 | 0.500 | 0.517 | 0.700 | 0.438 | 0.510 | 0.633 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 36, other language 7, both 0, none 17; in the first five ranked chunks same language 31, other language 5, both 2, none 22.

Retrieval latency of the accuracy run: median 1667 ms, interquartile range 1527 to 1844 ms, p95 12656 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1272 ms, interquartile range 1178 to 1422 ms, p95 12297 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
