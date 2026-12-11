# Run fixed-384-0-e5_large-bm25-rerank

Stage stage3. Chunk configuration fixed-384-0, embedding e5_large, method bm25, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.406 | 0.469 | 0.500 | 0.552 | 0.439 | 0.473 | 0.531 |
| administrative_processes (12) | 0.417 | 0.500 | 0.583 | 0.667 | 0.474 | 0.518 | 0.583 |
| courses (12) | 0.250 | 0.292 | 0.333 | 0.375 | 0.271 | 0.308 | 0.375 |
| deadlines (12) | 0.417 | 0.417 | 0.417 | 0.500 | 0.429 | 0.444 | 0.500 |
| requirements (12) | 0.542 | 0.667 | 0.667 | 0.667 | 0.583 | 0.621 | 0.667 |
| both-language (20) | 0.525 | 0.650 | 0.700 | 0.800 | 0.591 | 0.650 | 0.750 |
| one-language (28) | 0.321 | 0.339 | 0.357 | 0.375 | 0.330 | 0.346 | 0.375 |
| other-language-only (14) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (24) | 0.583 | 0.604 | 0.667 | 0.771 | 0.614 | 0.656 | 0.729 |
| en questions (24) | 0.229 | 0.333 | 0.333 | 0.333 | 0.264 | 0.289 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 0, both 0, none 23; in the first five ranked chunks same language 24, other language 0, both 0, none 24.

Retrieval latency of the accuracy run: median 3062 ms, interquartile range 2690 to 3619 ms, p95 4694 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1889 ms, interquartile range 1504 to 2169 ms, p95 3050 ms; reranking median 683 ms, interquartile range 567 to 1083 ms, p95 2165 ms.
