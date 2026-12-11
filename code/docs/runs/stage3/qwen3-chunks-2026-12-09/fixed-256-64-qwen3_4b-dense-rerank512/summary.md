# Run fixed-256-64-qwen3_4b-dense-rerank512

Stage 3. Chunk configuration fixed-256-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.743 | 0.854 | 0.854 | 0.875 | 0.781 | 0.814 | 0.896 |
| administrative_processes (12) | 0.917 | 0.917 | 0.917 | 0.917 | 0.917 | 0.917 | 1.000 |
| courses (12) | 0.750 | 0.917 | 0.917 | 1.000 | 0.804 | 0.862 | 1.000 |
| deadlines (12) | 0.583 | 0.667 | 0.667 | 0.667 | 0.625 | 0.636 | 0.667 |
| requirements (12) | 0.722 | 0.917 | 0.917 | 0.917 | 0.778 | 0.841 | 0.917 |
| both-language (20) | 0.833 | 0.950 | 0.950 | 0.950 | 0.867 | 0.905 | 1.000 |
| one-language (28) | 0.679 | 0.786 | 0.786 | 0.821 | 0.719 | 0.749 | 0.821 |
| other-language-only (14) | 0.714 | 0.750 | 0.750 | 0.786 | 0.724 | 0.744 | 0.786 |
| hu questions (24) | 0.736 | 0.854 | 0.854 | 0.875 | 0.771 | 0.810 | 0.917 |
| en questions (24) | 0.750 | 0.854 | 0.854 | 0.875 | 0.791 | 0.818 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 11, both 4, none 5; in the first five ranked chunks same language 19, other language 10, both 11, none 8.

Retrieval latency of the accuracy run: median 3661 ms, interquartile range 2618 to 5142 ms, p95 7265 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2433 ms, interquartile range 1355 to 3867 ms, p95 5849 ms; reranking median 677 ms, interquartile range 550 to 858 ms, p95 1071 ms.
