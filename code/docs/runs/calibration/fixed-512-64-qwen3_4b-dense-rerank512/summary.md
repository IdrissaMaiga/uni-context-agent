# Run fixed-512-64-qwen3_4b-dense-rerank512

Stage calibration. Chunk configuration fixed-512-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.667 | 0.917 | 0.917 | 0.917 | 0.792 | 0.824 | 0.917 |
| administrative_processes (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (4) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| deadlines (4) | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 |
| requirements (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| both-language (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.875 | 0.908 | 1.000 |
| one-language (8) | 0.625 | 0.875 | 0.875 | 0.875 | 0.750 | 0.783 | 0.875 |
| other-language-only (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.875 | 0.908 | 1.000 |
| hu questions (6) | 0.667 | 0.833 | 0.833 | 0.833 | 0.750 | 0.772 | 0.833 |
| en questions (6) | 0.667 | 1.000 | 1.000 | 1.000 | 0.833 | 0.877 | 1.000 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 4, both 1, none 1; in the first five ranked chunks same language 4, other language 4, both 3, none 1.

Retrieval latency of the accuracy run: median 3523 ms, interquartile range 3283 to 4167 ms, p95 8405 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1938 ms, interquartile range 1536 to 2273 ms, p95 6732 ms; reranking median 908 ms, interquartile range 838 to 1037 ms, p95 1456 ms.
