# Run structure-512-64-records-qwen3_4b-dense-rerank512

Stage all-questions. Chunk configuration structure-512-64-records, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code e94ff1c272d5 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.817 | 0.867 | 0.883 | 0.883 | 0.832 | 0.855 | 0.883 |
| administrative_processes (14) | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 |
| courses (16) | 0.813 | 0.813 | 0.875 | 0.875 | 0.775 | 0.837 | 0.875 |
| deadlines (16) | 0.625 | 0.750 | 0.750 | 0.750 | 0.688 | 0.704 | 0.750 |
| requirements (14) | 0.929 | 1.000 | 1.000 | 1.000 | 0.964 | 0.974 | 1.000 |
| both-language (24) | 0.833 | 0.958 | 0.958 | 0.958 | 0.896 | 0.912 | 0.958 |
| one-language (36) | 0.806 | 0.806 | 0.833 | 0.833 | 0.789 | 0.816 | 0.833 |
| other-language-only (18) | 0.806 | 0.806 | 0.833 | 0.833 | 0.789 | 0.816 | 0.833 |
| hu questions (30) | 0.817 | 0.850 | 0.867 | 0.867 | 0.823 | 0.844 | 0.867 |
| en questions (30) | 0.817 | 0.883 | 0.900 | 0.900 | 0.840 | 0.865 | 0.900 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 33, other language 15, both 5, none 7; in the first five ranked chunks same language 21, other language 15, both 17, none 7.

Retrieval latency of the accuracy run: median 2862 ms, interquartile range 2549 to 3336 ms, p95 4383 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1593 ms, interquartile range 1337 to 2023 ms, p95 3114 ms; reranking median 765 ms, interquartile range 684 to 844 ms, p95 1021 ms.
