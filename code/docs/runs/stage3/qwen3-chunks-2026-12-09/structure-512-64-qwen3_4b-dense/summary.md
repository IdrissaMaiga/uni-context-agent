# Run structure-512-64-qwen3_4b-dense

Stage stage3. Chunk configuration structure-512-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.646 | 0.813 | 0.854 | 0.854 | 0.725 | 0.765 | 0.854 |
| administrative_processes (12) | 0.667 | 0.917 | 0.917 | 0.917 | 0.792 | 0.824 | 0.917 |
| courses (12) | 0.583 | 0.667 | 0.833 | 0.833 | 0.621 | 0.704 | 0.833 |
| deadlines (12) | 0.500 | 0.667 | 0.667 | 0.667 | 0.569 | 0.594 | 0.667 |
| requirements (12) | 0.833 | 1.000 | 1.000 | 1.000 | 0.917 | 0.938 | 1.000 |
| both-language (20) | 0.800 | 0.950 | 0.950 | 0.950 | 0.867 | 0.888 | 0.950 |
| one-language (28) | 0.536 | 0.714 | 0.786 | 0.786 | 0.623 | 0.678 | 0.786 |
| other-language-only (14) | 0.464 | 0.714 | 0.786 | 0.786 | 0.586 | 0.650 | 0.786 |
| hu questions (24) | 0.688 | 0.792 | 0.833 | 0.833 | 0.733 | 0.766 | 0.833 |
| en questions (24) | 0.604 | 0.833 | 0.875 | 0.875 | 0.717 | 0.765 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 11, both 2, none 7; in the first five ranked chunks same language 19, other language 11, both 11, none 7.

Retrieval latency of the accuracy run: median 1675 ms, interquartile range 1521 to 1996 ms, p95 2765 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1263 ms, interquartile range 1138 to 1637 ms, p95 2279 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
