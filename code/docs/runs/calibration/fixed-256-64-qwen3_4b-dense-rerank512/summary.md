# Run fixed-256-64-qwen3_4b-dense-rerank512

Stage calibration. Chunk configuration fixed-256-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.333 | 0.708 | 0.833 | 0.833 | 0.492 | 0.582 | 0.833 |
| administrative_processes (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (4) | 0.250 | 0.375 | 0.750 | 0.750 | 0.350 | 0.463 | 0.750 |
| deadlines (4) | 0.250 | 0.750 | 0.750 | 0.750 | 0.458 | 0.533 | 0.750 |
| requirements (2) | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.500 | 1.000 |
| both-language (4) | 0.500 | 1.000 | 1.000 | 1.000 | 0.667 | 0.750 | 1.000 |
| one-language (8) | 0.250 | 0.563 | 0.750 | 0.750 | 0.404 | 0.498 | 0.750 |
| other-language-only (4) | 0.250 | 0.500 | 0.750 | 0.750 | 0.383 | 0.477 | 0.750 |
| hu questions (6) | 0.333 | 0.750 | 0.833 | 0.833 | 0.506 | 0.596 | 0.833 |
| en questions (6) | 0.333 | 0.667 | 0.833 | 0.833 | 0.478 | 0.568 | 0.833 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 7, other language 3, both 0, none 2; in the first five ranked chunks same language 7, other language 3, both 0, none 2.

Retrieval latency of the accuracy run: median 2269 ms, interquartile range 2114 to 2487 ms, p95 2824 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1198 ms, interquartile range 1094 to 1493 ms, p95 1693 ms; reranking median 636 ms, interquartile range 548 to 739 ms, p95 845 ms.
