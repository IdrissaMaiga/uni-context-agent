# Run fixed-256-64-records-qwen3_4b-dense-rerank512

Stage all-questions. Chunk configuration fixed-256-64-records, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code e94ff1c272d5 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.703 | 0.867 | 0.883 | 0.883 | 0.763 | 0.806 | 0.900 |
| administrative_processes (14) | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 1.000 |
| courses (16) | 0.781 | 0.875 | 0.938 | 0.938 | 0.809 | 0.866 | 0.938 |
| deadlines (16) | 0.500 | 0.688 | 0.688 | 0.688 | 0.583 | 0.610 | 0.688 |
| requirements (14) | 0.619 | 1.000 | 1.000 | 1.000 | 0.750 | 0.838 | 1.000 |
| both-language (24) | 0.778 | 0.958 | 0.958 | 0.958 | 0.833 | 0.879 | 1.000 |
| one-language (36) | 0.653 | 0.806 | 0.833 | 0.833 | 0.716 | 0.757 | 0.833 |
| other-language-only (18) | 0.722 | 0.806 | 0.833 | 0.833 | 0.752 | 0.778 | 0.833 |
| hu questions (30) | 0.672 | 0.850 | 0.867 | 0.867 | 0.736 | 0.787 | 0.900 |
| en questions (30) | 0.733 | 0.883 | 0.900 | 0.900 | 0.790 | 0.824 | 0.900 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 35, other language 15, both 4, none 6; in the first five ranked chunks same language 27, other language 15, both 11, none 7.

Retrieval latency of the accuracy run: median 2190 ms, interquartile range 2037 to 2350 ms, p95 2616 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1214 ms, interquartile range 1101 to 1348 ms, p95 1610 ms; reranking median 554 ms, interquartile range 508 to 656 ms, p95 746 ms.
