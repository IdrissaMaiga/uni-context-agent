# Run structure-512-64-qwen3_4b-dense-rerank

Stage calibration. Chunk configuration structure-512-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd5c65a94b26.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.917 | 0.917 | 0.917 | 0.958 | 0.844 | 0.930 | 0.917 |
| administrative_processes (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (4) | 0.750 | 0.750 | 0.750 | 0.875 | 0.531 | 0.789 | 0.750 |
| deadlines (4) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| requirements (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (4) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| one-language (8) | 0.875 | 0.875 | 0.875 | 0.938 | 0.766 | 0.895 | 0.875 |
| other-language-only (4) | 0.875 | 0.875 | 0.875 | 1.000 | 0.781 | 0.914 | 0.875 |
| hu questions (6) | 0.917 | 0.917 | 0.917 | 0.917 | 0.833 | 0.917 | 0.917 |
| en questions (6) | 0.917 | 0.917 | 0.917 | 1.000 | 0.854 | 0.943 | 0.917 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 3, both 1, none 2; in the first five ranked chunks same language 4, other language 3, both 3, none 2.

Retrieval latency of the accuracy run: median 5011 ms, interquartile range 3750 to 5619 ms, p95 6541 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 3786 ms, interquartile range 2650 to 4367 ms, p95 5544 ms; reranking median 657 ms, interquartile range 529 to 750 ms, p95 1030 ms.
