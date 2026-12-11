# Run semantic-512-records-qwen3_4b-dense-rerank512-xl-en

Stage all-questions. Chunk configuration semantic-512-records, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.839 | 0.900 | 0.900 | 0.900 | 0.856 | 0.877 | 0.900 |
| administrative_processes (14) | 0.929 | 1.000 | 1.000 | 1.000 | 0.964 | 0.974 | 1.000 |
| courses (16) | 0.875 | 0.875 | 0.875 | 0.875 | 0.875 | 0.875 | 0.875 |
| deadlines (16) | 0.625 | 0.750 | 0.750 | 0.750 | 0.688 | 0.704 | 0.750 |
| requirements (14) | 0.952 | 1.000 | 1.000 | 1.000 | 0.917 | 0.979 | 1.000 |
| both-language (24) | 0.972 | 1.000 | 1.000 | 1.000 | 0.951 | 0.988 | 1.000 |
| one-language (36) | 0.750 | 0.833 | 0.833 | 0.833 | 0.792 | 0.803 | 0.833 |
| other-language-only (18) | 0.778 | 0.833 | 0.833 | 0.833 | 0.806 | 0.813 | 0.833 |
| hu questions (30) | 0.822 | 0.900 | 0.900 | 0.900 | 0.844 | 0.870 | 0.900 |
| en questions (30) | 0.856 | 0.900 | 0.900 | 0.900 | 0.867 | 0.884 | 0.900 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 31, other language 15, both 8, none 6; in the first five ranked chunks same language 23, other language 17, both 14, none 6.

Cross-lingual query of the chat on for questions in en, translated by z-ai/glm-5.3-flash. 0 of the 40 translations equalled the question, so those questions were retrieved by their own query alone.

Retrieval latency of the accuracy run: median 3554 ms, interquartile range 2565 to 4551 ms, p95 6189 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1407 ms, interquartile range 1222 to 1668 ms, p95 2311 ms; reranking median 631 ms, interquartile range 553 to 737 ms, p95 942 ms; translation median 1710 ms, interquartile range 1241 to 2278 ms, p95 3782 ms.
