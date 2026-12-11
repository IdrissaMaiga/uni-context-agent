# Run fixed-384-0-e5_large-dense-rerank

Stage stage3. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.542 | 0.583 | 0.615 | 0.635 | 0.564 | 0.585 | 0.615 |
| administrative_processes (12) | 0.500 | 0.500 | 0.583 | 0.583 | 0.517 | 0.532 | 0.583 |
| courses (12) | 0.500 | 0.542 | 0.542 | 0.542 | 0.500 | 0.521 | 0.542 |
| deadlines (12) | 0.500 | 0.500 | 0.500 | 0.583 | 0.508 | 0.524 | 0.500 |
| requirements (12) | 0.667 | 0.792 | 0.833 | 0.833 | 0.729 | 0.763 | 0.833 |
| both-language (20) | 0.650 | 0.725 | 0.800 | 0.850 | 0.702 | 0.742 | 0.800 |
| one-language (28) | 0.464 | 0.482 | 0.482 | 0.482 | 0.464 | 0.473 | 0.482 |
| other-language-only (14) | 0.357 | 0.357 | 0.357 | 0.357 | 0.357 | 0.357 | 0.357 |
| hu questions (24) | 0.625 | 0.646 | 0.646 | 0.688 | 0.629 | 0.647 | 0.646 |
| en questions (24) | 0.458 | 0.521 | 0.583 | 0.583 | 0.498 | 0.523 | 0.583 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 22, other language 6, both 1, none 19; in the first five ranked chunks same language 21, other language 6, both 2, none 19.

Retrieval latency of the accuracy run: median 2965 ms, interquartile range 2563 to 3435 ms, p95 5314 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1794 ms, interquartile range 1496 to 2149 ms, p95 2474 ms; reranking median 653 ms, interquartile range 580 to 836 ms, p95 3423 ms.
