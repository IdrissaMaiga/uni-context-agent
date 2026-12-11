# Run structure-512-64-qwen3_4b-dense

Stage all-questions. Chunk configuration structure-512-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.625 | 0.783 | 0.833 | 0.875 | 0.696 | 0.755 | 0.850 |
| administrative_processes (14) | 0.714 | 0.929 | 0.929 | 0.929 | 0.821 | 0.849 | 0.929 |
| courses (16) | 0.469 | 0.563 | 0.750 | 0.844 | 0.495 | 0.635 | 0.750 |
| deadlines (16) | 0.500 | 0.688 | 0.688 | 0.750 | 0.583 | 0.624 | 0.750 |
| requirements (14) | 0.857 | 1.000 | 1.000 | 1.000 | 0.929 | 0.947 | 1.000 |
| both-language (24) | 0.833 | 0.958 | 0.958 | 0.958 | 0.889 | 0.907 | 0.958 |
| one-language (36) | 0.486 | 0.667 | 0.750 | 0.819 | 0.567 | 0.654 | 0.778 |
| other-language-only (18) | 0.500 | 0.694 | 0.750 | 0.833 | 0.579 | 0.670 | 0.750 |
| hu questions (30) | 0.617 | 0.750 | 0.817 | 0.850 | 0.678 | 0.733 | 0.850 |
| en questions (30) | 0.633 | 0.817 | 0.850 | 0.900 | 0.714 | 0.777 | 0.850 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 35, other language 13, both 2, none 10; in the first five ranked chunks same language 24, other language 13, both 12, none 11.

Retrieval latency of the accuracy run: median 1946 ms, interquartile range 1557 to 3792 ms, p95 5998 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1530 ms, interquartile range 1166 to 3470 ms, p95 5659 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
