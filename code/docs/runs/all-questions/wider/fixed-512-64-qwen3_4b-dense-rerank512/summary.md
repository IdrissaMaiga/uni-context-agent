# Run fixed-512-64-qwen3_4b-dense-rerank512

Stage all-questions. Chunk configuration fixed-512-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.725 | 0.833 | 0.850 | 0.850 | 0.773 | 0.799 | 0.850 |
| administrative_processes (14) | 0.857 | 0.929 | 0.929 | 0.929 | 0.893 | 0.902 | 0.929 |
| courses (16) | 0.625 | 0.813 | 0.875 | 0.875 | 0.713 | 0.763 | 0.875 |
| deadlines (16) | 0.625 | 0.625 | 0.625 | 0.625 | 0.625 | 0.625 | 0.625 |
| requirements (14) | 0.821 | 1.000 | 1.000 | 1.000 | 0.893 | 0.934 | 1.000 |
| both-language (24) | 0.813 | 0.958 | 0.958 | 0.958 | 0.875 | 0.905 | 0.958 |
| one-language (36) | 0.667 | 0.750 | 0.778 | 0.778 | 0.706 | 0.728 | 0.778 |
| other-language-only (18) | 0.667 | 0.750 | 0.778 | 0.778 | 0.706 | 0.726 | 0.778 |
| hu questions (30) | 0.733 | 0.817 | 0.833 | 0.833 | 0.773 | 0.792 | 0.833 |
| en questions (30) | 0.717 | 0.850 | 0.867 | 0.867 | 0.773 | 0.805 | 0.867 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 32, other language 14, both 5, none 9; in the first five ranked chunks same language 24, other language 14, both 13, none 9.

Retrieval latency of the accuracy run: median 2872 ms, interquartile range 2550 to 3440 ms, p95 4689 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1464 ms, interquartile range 1290 to 1761 ms, p95 2826 ms; reranking median 858 ms, interquartile range 739 to 999 ms, p95 1321 ms.
