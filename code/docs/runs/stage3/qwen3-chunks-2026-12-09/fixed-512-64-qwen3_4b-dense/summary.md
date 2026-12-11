# Run fixed-512-64-qwen3_4b-dense

Stage 3. Chunk configuration fixed-512-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.646 | 0.792 | 0.833 | 0.833 | 0.705 | 0.749 | 0.813 |
| administrative_processes (12) | 0.583 | 0.833 | 0.917 | 0.917 | 0.711 | 0.762 | 0.833 |
| courses (12) | 0.750 | 0.750 | 0.833 | 0.833 | 0.704 | 0.784 | 0.833 |
| deadlines (12) | 0.500 | 0.583 | 0.583 | 0.583 | 0.542 | 0.553 | 0.583 |
| requirements (12) | 0.750 | 1.000 | 1.000 | 1.000 | 0.861 | 0.897 | 1.000 |
| both-language (20) | 0.600 | 0.900 | 0.950 | 0.950 | 0.752 | 0.802 | 0.900 |
| one-language (28) | 0.679 | 0.714 | 0.750 | 0.750 | 0.671 | 0.711 | 0.750 |
| other-language-only (14) | 0.679 | 0.679 | 0.714 | 0.714 | 0.661 | 0.694 | 0.714 |
| hu questions (24) | 0.646 | 0.771 | 0.833 | 0.833 | 0.697 | 0.743 | 0.833 |
| en questions (24) | 0.646 | 0.813 | 0.833 | 0.833 | 0.712 | 0.755 | 0.792 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 27, other language 10, both 2, none 9; in the first five ranked chunks same language 21, other language 11, both 8, none 8.

Retrieval latency of the accuracy run: median 1901 ms, interquartile range 1786 to 2123 ms, p95 2663 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1441 ms, interquartile range 1296 to 1606 ms, p95 1979 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
