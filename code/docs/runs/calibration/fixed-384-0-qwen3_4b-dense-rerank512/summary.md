# Run fixed-384-0-qwen3_4b-dense-rerank

Stage calibration. Chunk configuration fixed-384-0, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd5c65a94b26.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.667 | 0.792 | 0.792 | 0.792 | 0.653 | 0.735 | 0.792 |
| administrative_processes (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (4) | 0.750 | 0.875 | 0.875 | 0.875 | 0.625 | 0.829 | 0.875 |
| deadlines (4) | 0.250 | 0.500 | 0.500 | 0.500 | 0.333 | 0.375 | 0.500 |
| requirements (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (4) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| one-language (8) | 0.500 | 0.688 | 0.688 | 0.688 | 0.479 | 0.602 | 0.688 |
| other-language-only (4) | 0.625 | 0.875 | 0.875 | 0.875 | 0.583 | 0.750 | 0.875 |
| hu questions (6) | 0.583 | 0.667 | 0.667 | 0.667 | 0.583 | 0.636 | 0.667 |
| en questions (6) | 0.750 | 0.917 | 0.917 | 0.917 | 0.722 | 0.833 | 0.917 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 5, other language 3, both 1, none 3; in the first five ranked chunks same language 4, other language 3, both 2, none 3.

Retrieval latency of the accuracy run: median 4727 ms, interquartile range 3940 to 5299 ms, p95 8308 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 3584 ms, interquartile range 2987 to 4182 ms, p95 7461 ms; reranking median 673 ms, interquartile range 562 to 764 ms, p95 990 ms.
