# Run semantic-512-qwen3_4b-dense-rerank512

Stage 3. Chunk configuration semantic-512, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.764 | 0.875 | 0.875 | 0.875 | 0.806 | 0.830 | 0.875 |
| administrative_processes (12) | 0.917 | 1.000 | 1.000 | 1.000 | 0.958 | 0.969 | 1.000 |
| courses (12) | 0.667 | 0.833 | 0.833 | 0.833 | 0.750 | 0.772 | 0.833 |
| deadlines (12) | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 |
| requirements (12) | 0.806 | 1.000 | 1.000 | 1.000 | 0.847 | 0.914 | 1.000 |
| both-language (20) | 0.933 | 1.000 | 1.000 | 1.000 | 0.942 | 0.973 | 1.000 |
| one-language (28) | 0.643 | 0.786 | 0.786 | 0.786 | 0.708 | 0.728 | 0.786 |
| other-language-only (14) | 0.643 | 0.786 | 0.786 | 0.786 | 0.702 | 0.724 | 0.786 |
| hu questions (24) | 0.778 | 0.875 | 0.875 | 0.875 | 0.806 | 0.837 | 0.875 |
| en questions (24) | 0.750 | 0.875 | 0.875 | 0.875 | 0.806 | 0.823 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 26, other language 11, both 5, none 6; in the first five ranked chunks same language 19, other language 11, both 12, none 6.

Retrieval latency of the accuracy run: median 2586 ms, interquartile range 2354 to 2790 ms, p95 4163 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1497 ms, interquartile range 1266 to 1786 ms, p95 2841 ms; reranking median 647 ms, interquartile range 556 to 751 ms, p95 1041 ms.
