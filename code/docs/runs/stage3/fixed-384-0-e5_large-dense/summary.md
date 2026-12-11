# Run fixed-384-0-e5_large-dense

Stage stage3. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.406 | 0.563 | 0.583 | 0.635 | 0.472 | 0.518 | 0.615 |
| administrative_processes (12) | 0.333 | 0.583 | 0.583 | 0.583 | 0.417 | 0.458 | 0.583 |
| courses (12) | 0.417 | 0.417 | 0.417 | 0.542 | 0.425 | 0.454 | 0.458 |
| deadlines (12) | 0.333 | 0.500 | 0.500 | 0.583 | 0.415 | 0.455 | 0.583 |
| requirements (12) | 0.542 | 0.750 | 0.833 | 0.833 | 0.632 | 0.704 | 0.833 |
| both-language (20) | 0.525 | 0.850 | 0.850 | 0.850 | 0.642 | 0.707 | 0.850 |
| one-language (28) | 0.321 | 0.357 | 0.393 | 0.482 | 0.351 | 0.383 | 0.446 |
| other-language-only (14) | 0.143 | 0.143 | 0.214 | 0.357 | 0.178 | 0.218 | 0.286 |
| hu questions (24) | 0.542 | 0.667 | 0.667 | 0.688 | 0.590 | 0.616 | 0.688 |
| en questions (24) | 0.271 | 0.458 | 0.500 | 0.583 | 0.354 | 0.419 | 0.542 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 4, both 0, none 19; in the first five ranked chunks same language 23, other language 3, both 2, none 20.

Retrieval latency of the accuracy run: median 2221 ms, interquartile range 1882 to 2405 ms, p95 2983 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1873 ms, interquartile range 1586 to 2088 ms, p95 2676 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
