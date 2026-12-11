# Run fixed-384-0-e5_large-dense-rerank

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.500 | 0.550 | 0.600 | 0.625 | 0.529 | 0.558 | 0.608 |
| administrative_processes (14) | 0.500 | 0.571 | 0.643 | 0.643 | 0.550 | 0.573 | 0.643 |
| courses (16) | 0.375 | 0.406 | 0.438 | 0.469 | 0.375 | 0.415 | 0.469 |
| deadlines (16) | 0.438 | 0.438 | 0.500 | 0.563 | 0.456 | 0.480 | 0.500 |
| requirements (14) | 0.714 | 0.821 | 0.857 | 0.857 | 0.768 | 0.797 | 0.857 |
| both-language (24) | 0.667 | 0.771 | 0.833 | 0.875 | 0.731 | 0.770 | 0.833 |
| one-language (36) | 0.389 | 0.403 | 0.444 | 0.458 | 0.394 | 0.417 | 0.458 |
| other-language-only (18) | 0.278 | 0.278 | 0.278 | 0.278 | 0.278 | 0.278 | 0.278 |
| hu questions (30) | 0.567 | 0.617 | 0.667 | 0.717 | 0.593 | 0.631 | 0.683 |
| en questions (30) | 0.433 | 0.483 | 0.533 | 0.533 | 0.465 | 0.485 | 0.533 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 6, both 1, none 25; in the first five ranked chunks same language 27, other language 6, both 2, none 25.

Retrieval latency of the accuracy run: median 2880 ms, interquartile range 2537 to 3410 ms, p95 5210 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1742 ms, interquartile range 1487 to 2087 ms, p95 2436 ms; reranking median 653 ms, interquartile range 554 to 805 ms, p95 3227 ms.
