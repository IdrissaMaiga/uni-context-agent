# Run fixed-384-0-e5_large-hybrid-rerank

Stage calibration. Chunk configuration fixed-384-0, embedding e5_large, method hybrid, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.333 | 0.458 | 0.458 | 0.583 | 0.384 | 0.445 | 0.500 |
| administrative_processes (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| courses (4) | 0.000 | 0.125 | 0.125 | 0.250 | 0.000 | 0.102 | 0.250 |
| deadlines (4) | 0.250 | 0.250 | 0.250 | 0.500 | 0.278 | 0.325 | 0.250 |
| requirements (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.875 | 0.908 | 1.000 |
| one-language (8) | 0.125 | 0.188 | 0.188 | 0.375 | 0.139 | 0.214 | 0.250 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (6) | 0.333 | 0.583 | 0.583 | 0.833 | 0.435 | 0.557 | 0.667 |
| en questions (6) | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 5, other language 0, both 0, none 7; in the first five ranked chunks same language 5, other language 0, both 0, none 7.

Retrieval latency of the accuracy run: median 2767 ms, interquartile range 2385 to 3209 ms, p95 5768 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1725 ms, interquartile range 1485 to 2111 ms, p95 4610 ms; reranking median 591 ms, interquartile range 532 to 648 ms, p95 944 ms.
