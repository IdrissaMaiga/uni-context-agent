# Run structure-512-64-records-qwen3_4b-dense-rerank512

Stage 3. Chunk configuration structure-512-64-records, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code e94ff1c272d5 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.771 | 0.833 | 0.854 | 0.854 | 0.790 | 0.818 | 0.854 |
| administrative_processes (12) | 0.917 | 0.917 | 0.917 | 0.917 | 0.917 | 0.917 | 0.917 |
| courses (12) | 0.750 | 0.750 | 0.833 | 0.833 | 0.700 | 0.782 | 0.833 |
| deadlines (12) | 0.500 | 0.667 | 0.667 | 0.667 | 0.583 | 0.605 | 0.667 |
| requirements (12) | 0.917 | 1.000 | 1.000 | 1.000 | 0.958 | 0.969 | 1.000 |
| both-language (20) | 0.800 | 0.950 | 0.950 | 0.950 | 0.875 | 0.895 | 0.950 |
| one-language (28) | 0.750 | 0.750 | 0.786 | 0.786 | 0.729 | 0.764 | 0.786 |
| other-language-only (14) | 0.750 | 0.750 | 0.786 | 0.786 | 0.729 | 0.764 | 0.786 |
| hu questions (24) | 0.771 | 0.813 | 0.833 | 0.833 | 0.779 | 0.805 | 0.833 |
| en questions (24) | 0.771 | 0.854 | 0.875 | 0.875 | 0.800 | 0.831 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 26, other language 11, both 4, none 7; in the first five ranked chunks same language 16, other language 11, both 14, none 7.

Retrieval latency of the accuracy run: median 2953 ms, interquartile range 2610 to 3498 ms, p95 4386 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1679 ms, interquartile range 1380 to 2191 ms, p95 3207 ms; reranking median 762 ms, interquartile range 674 to 837 ms, p95 1044 ms.
