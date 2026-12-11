# Run semantic-512-records-qwen3_4b-dense-rerank512

Stage 3. Chunk configuration semantic-512-records, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code e94ff1c272d5 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.826 | 0.875 | 0.875 | 0.875 | 0.837 | 0.853 | 0.875 |
| administrative_processes (12) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (12) | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 |
| deadlines (12) | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 |
| requirements (12) | 0.806 | 1.000 | 1.000 | 1.000 | 0.847 | 0.914 | 1.000 |
| both-language (20) | 0.933 | 1.000 | 1.000 | 1.000 | 0.942 | 0.973 | 1.000 |
| one-language (28) | 0.750 | 0.786 | 0.786 | 0.786 | 0.762 | 0.768 | 0.786 |
| other-language-only (14) | 0.714 | 0.786 | 0.786 | 0.786 | 0.738 | 0.750 | 0.786 |
| hu questions (24) | 0.861 | 0.875 | 0.875 | 0.875 | 0.847 | 0.868 | 0.875 |
| en questions (24) | 0.792 | 0.875 | 0.875 | 0.875 | 0.826 | 0.839 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 26, other language 11, both 5, none 6; in the first five ranked chunks same language 19, other language 11, both 12, none 6.

Retrieval latency of the accuracy run: median 2510 ms, interquartile range 2221 to 2947 ms, p95 5479 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1461 ms, interquartile range 1241 to 1792 ms, p95 4412 ms; reranking median 666 ms, interquartile range 555 to 738 ms, p95 982 ms.
