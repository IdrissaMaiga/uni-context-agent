# Run fixed-256-64-qwen3_4b-dense-rerank512

Stage all-questions. Chunk configuration fixed-256-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.661 | 0.825 | 0.850 | 0.867 | 0.723 | 0.768 | 0.883 |
| administrative_processes (14) | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 0.929 | 1.000 |
| courses (16) | 0.625 | 0.781 | 0.875 | 0.938 | 0.690 | 0.762 | 0.938 |
| deadlines (16) | 0.500 | 0.688 | 0.688 | 0.688 | 0.583 | 0.610 | 0.688 |
| requirements (14) | 0.619 | 0.929 | 0.929 | 0.929 | 0.714 | 0.793 | 0.929 |
| both-language (24) | 0.778 | 0.958 | 0.958 | 0.958 | 0.833 | 0.879 | 1.000 |
| one-language (36) | 0.583 | 0.736 | 0.778 | 0.806 | 0.649 | 0.693 | 0.806 |
| other-language-only (18) | 0.611 | 0.694 | 0.750 | 0.778 | 0.649 | 0.685 | 0.778 |
| hu questions (30) | 0.656 | 0.833 | 0.850 | 0.867 | 0.718 | 0.767 | 0.900 |
| en questions (30) | 0.667 | 0.817 | 0.850 | 0.867 | 0.728 | 0.768 | 0.867 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 35, other language 14, both 4, none 7; in the first five ranked chunks same language 26, other language 13, both 11, none 10.

Retrieval latency of the accuracy run: median 2731 ms, interquartile range 2355 to 4377 ms, p95 7185 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1588 ms, interquartile range 1278 to 3002 ms, p95 5798 ms; reranking median 660 ms, interquartile range 549 to 826 ms, p95 988 ms.
