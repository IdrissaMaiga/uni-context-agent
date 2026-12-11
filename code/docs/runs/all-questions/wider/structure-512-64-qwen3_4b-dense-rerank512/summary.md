# Run structure-512-64-qwen3_4b-dense-rerank

Stage all-questions. Chunk configuration structure-512-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd5c65a94b26 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.800 | 0.850 | 0.867 | 0.875 | 0.800 | 0.841 | 0.867 |
| administrative_processes (14) | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 |
| courses (16) | 0.750 | 0.750 | 0.813 | 0.844 | 0.658 | 0.784 | 0.813 |
| deadlines (16) | 0.625 | 0.750 | 0.750 | 0.750 | 0.688 | 0.704 | 0.750 |
| requirements (14) | 0.929 | 1.000 | 1.000 | 1.000 | 0.964 | 0.974 | 1.000 |
| both-language (24) | 0.833 | 0.958 | 0.958 | 0.958 | 0.896 | 0.912 | 0.958 |
| one-language (36) | 0.778 | 0.778 | 0.806 | 0.819 | 0.737 | 0.793 | 0.806 |
| other-language-only (18) | 0.778 | 0.778 | 0.806 | 0.833 | 0.740 | 0.797 | 0.806 |
| hu questions (30) | 0.800 | 0.833 | 0.850 | 0.850 | 0.790 | 0.827 | 0.850 |
| en questions (30) | 0.800 | 0.867 | 0.883 | 0.900 | 0.811 | 0.854 | 0.883 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 32, other language 14, both 5, none 9; in the first five ranked chunks same language 20, other language 14, both 17, none 9.

Retrieval latency of the accuracy run: median 2771 ms, interquartile range 2299 to 5509 ms, p95 6923 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1550 ms, interquartile range 1178 to 4093 ms, p95 5902 ms; reranking median 680 ms, interquartile range 575 to 758 ms, p95 988 ms.
