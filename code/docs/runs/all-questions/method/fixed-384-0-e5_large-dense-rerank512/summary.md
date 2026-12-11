# Run fixed-384-0-e5_large-dense-rerank512

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 68ba50aa0310.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.537 | 0.600 | 0.625 | 0.625 | 0.539 | 0.584 | 0.625 |
| administrative_processes (14) | 0.554 | 0.643 | 0.643 | 0.643 | 0.560 | 0.601 | 0.643 |
| courses (16) | 0.438 | 0.438 | 0.469 | 0.469 | 0.375 | 0.451 | 0.469 |
| deadlines (16) | 0.438 | 0.500 | 0.563 | 0.563 | 0.481 | 0.501 | 0.563 |
| requirements (14) | 0.750 | 0.857 | 0.857 | 0.857 | 0.774 | 0.813 | 0.857 |
| both-language (24) | 0.719 | 0.875 | 0.875 | 0.875 | 0.757 | 0.809 | 0.875 |
| one-language (36) | 0.417 | 0.417 | 0.458 | 0.458 | 0.394 | 0.433 | 0.458 |
| other-language-only (18) | 0.278 | 0.278 | 0.278 | 0.278 | 0.278 | 0.278 | 0.278 |
| hu questions (30) | 0.625 | 0.667 | 0.717 | 0.717 | 0.607 | 0.671 | 0.717 |
| en questions (30) | 0.450 | 0.533 | 0.533 | 0.533 | 0.472 | 0.496 | 0.533 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 31, other language 5, both 0, none 24; in the first five ranked chunks same language 28, other language 5, both 3, none 24.

Retrieval latency of the accuracy run: median 2616 ms, interquartile range 2252 to 3185 ms, p95 13359 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1523 ms, interquartile range 1210 to 2081 ms, p95 12301 ms; reranking median 672 ms, interquartile range 618 to 691 ms, p95 1080 ms.
