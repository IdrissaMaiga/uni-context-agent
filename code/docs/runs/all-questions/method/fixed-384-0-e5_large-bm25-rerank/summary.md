# Run fixed-384-0-e5_large-bm25-rerank

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method bm25, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.375 | 0.450 | 0.483 | 0.542 | 0.411 | 0.451 | 0.508 |
| administrative_processes (14) | 0.429 | 0.571 | 0.643 | 0.714 | 0.513 | 0.561 | 0.643 |
| courses (16) | 0.188 | 0.250 | 0.313 | 0.344 | 0.203 | 0.259 | 0.344 |
| deadlines (16) | 0.375 | 0.375 | 0.375 | 0.500 | 0.391 | 0.415 | 0.438 |
| requirements (14) | 0.536 | 0.643 | 0.643 | 0.643 | 0.571 | 0.603 | 0.643 |
| both-language (24) | 0.521 | 0.667 | 0.708 | 0.792 | 0.597 | 0.651 | 0.750 |
| one-language (36) | 0.278 | 0.306 | 0.333 | 0.375 | 0.288 | 0.318 | 0.347 |
| other-language-only (18) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (30) | 0.500 | 0.567 | 0.633 | 0.750 | 0.545 | 0.604 | 0.683 |
| en questions (30) | 0.250 | 0.333 | 0.333 | 0.333 | 0.278 | 0.298 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 29, other language 0, both 0, none 31; in the first five ranked chunks same language 28, other language 0, both 0, none 32.

Retrieval latency of the accuracy run: median 3052 ms, interquartile range 2626 to 3690 ms, p95 6173 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1867 ms, interquartile range 1473 to 2240 ms, p95 5116 ms; reranking median 654 ms, interquartile range 564 to 970 ms, p95 1838 ms.
