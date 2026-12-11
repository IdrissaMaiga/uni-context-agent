# Run fixed-384-0-e5_large-hybrid-rerank

Stage stage3. Chunk configuration fixed-384-0, embedding e5_large, method hybrid, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.479 | 0.531 | 0.563 | 0.625 | 0.514 | 0.543 | 0.583 |
| administrative_processes (12) | 0.500 | 0.500 | 0.583 | 0.667 | 0.529 | 0.560 | 0.583 |
| courses (12) | 0.417 | 0.458 | 0.500 | 0.583 | 0.446 | 0.485 | 0.500 |
| deadlines (12) | 0.417 | 0.417 | 0.417 | 0.500 | 0.427 | 0.443 | 0.500 |
| requirements (12) | 0.583 | 0.750 | 0.750 | 0.750 | 0.653 | 0.683 | 0.750 |
| both-language (20) | 0.650 | 0.750 | 0.800 | 0.900 | 0.715 | 0.762 | 0.850 |
| one-language (28) | 0.357 | 0.375 | 0.393 | 0.429 | 0.370 | 0.386 | 0.393 |
| other-language-only (14) | 0.143 | 0.143 | 0.143 | 0.143 | 0.143 | 0.143 | 0.143 |
| hu questions (24) | 0.625 | 0.646 | 0.667 | 0.792 | 0.649 | 0.684 | 0.708 |
| en questions (24) | 0.333 | 0.417 | 0.458 | 0.458 | 0.378 | 0.401 | 0.458 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 2, both 1, none 20; in the first five ranked chunks same language 23, other language 2, both 2, none 21.

Retrieval latency of the accuracy run: median 2957 ms, interquartile range 2495 to 3343 ms, p95 5234 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1875 ms, interquartile range 1493 to 2191 ms, p95 3063 ms; reranking median 636 ms, interquartile range 560 to 749 ms, p95 2535 ms.
