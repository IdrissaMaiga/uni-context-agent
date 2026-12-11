# Run semantic-512-qwen3_4b-dense

Stage 3. Chunk configuration semantic-512, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.597 | 0.743 | 0.813 | 0.875 | 0.678 | 0.734 | 0.875 |
| administrative_processes (12) | 0.667 | 0.917 | 1.000 | 1.000 | 0.813 | 0.860 | 1.000 |
| courses (12) | 0.500 | 0.750 | 0.750 | 0.833 | 0.608 | 0.662 | 0.833 |
| deadlines (12) | 0.333 | 0.417 | 0.583 | 0.667 | 0.426 | 0.484 | 0.667 |
| requirements (12) | 0.889 | 0.889 | 0.917 | 1.000 | 0.864 | 0.929 | 1.000 |
| both-language (20) | 0.883 | 0.933 | 0.950 | 1.000 | 0.893 | 0.939 | 1.000 |
| one-language (28) | 0.393 | 0.607 | 0.714 | 0.786 | 0.524 | 0.587 | 0.786 |
| other-language-only (14) | 0.286 | 0.500 | 0.714 | 0.786 | 0.443 | 0.526 | 0.786 |
| hu questions (24) | 0.694 | 0.819 | 0.833 | 0.875 | 0.736 | 0.786 | 0.875 |
| en questions (24) | 0.500 | 0.667 | 0.792 | 0.875 | 0.619 | 0.681 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 29, other language 11, both 2, none 6; in the first five ranked chunks same language 18, other language 10, both 11, none 9.

Retrieval latency of the accuracy run: median 2480 ms, interquartile range 2127 to 3164 ms, p95 3936 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2068 ms, interquartile range 1739 to 2730 ms, p95 3545 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
