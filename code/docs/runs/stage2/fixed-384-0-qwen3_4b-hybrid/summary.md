# Run fixed-384-0-qwen3_4b-hybrid

Stage stage2. Chunk configuration fixed-384-0, embedding qwen3_4b, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.406 | 0.615 | 0.656 | 0.760 | 0.511 | 0.577 | 0.719 |
| administrative_processes (12) | 0.583 | 0.750 | 0.750 | 0.750 | 0.653 | 0.678 | 0.750 |
| courses (12) | 0.250 | 0.542 | 0.625 | 0.708 | 0.410 | 0.494 | 0.708 |
| deadlines (12) | 0.250 | 0.500 | 0.500 | 0.583 | 0.356 | 0.410 | 0.500 |
| requirements (12) | 0.542 | 0.667 | 0.750 | 1.000 | 0.624 | 0.727 | 0.917 |
| both-language (20) | 0.575 | 0.800 | 0.850 | 0.900 | 0.679 | 0.743 | 0.900 |
| one-language (28) | 0.286 | 0.482 | 0.518 | 0.661 | 0.390 | 0.459 | 0.589 |
| other-language-only (14) | 0.143 | 0.286 | 0.286 | 0.536 | 0.239 | 0.311 | 0.393 |
| hu questions (24) | 0.458 | 0.729 | 0.813 | 0.833 | 0.583 | 0.648 | 0.833 |
| en questions (24) | 0.354 | 0.500 | 0.500 | 0.688 | 0.438 | 0.506 | 0.604 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 29, other language 5, both 0, none 14; in the first five ranked chunks same language 25, other language 4, both 2, none 17.

Retrieval latency of the accuracy run: median 1620 ms, interquartile range 1520 to 1729 ms, p95 1873 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1251 ms, interquartile range 1171 to 1349 ms, p95 1542 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
