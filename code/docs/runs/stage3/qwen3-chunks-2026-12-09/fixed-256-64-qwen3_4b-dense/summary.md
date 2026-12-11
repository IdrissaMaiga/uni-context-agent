# Run fixed-256-64-qwen3_4b-dense

Stage 3. Chunk configuration fixed-256-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.503 | 0.708 | 0.833 | 0.875 | 0.611 | 0.685 | 0.896 |
| administrative_processes (12) | 0.583 | 0.833 | 0.917 | 0.917 | 0.711 | 0.762 | 1.000 |
| courses (12) | 0.583 | 0.667 | 0.917 | 1.000 | 0.687 | 0.764 | 1.000 |
| deadlines (12) | 0.167 | 0.500 | 0.667 | 0.667 | 0.343 | 0.423 | 0.667 |
| requirements (12) | 0.681 | 0.833 | 0.833 | 0.917 | 0.703 | 0.790 | 0.917 |
| both-language (20) | 0.658 | 0.950 | 0.950 | 0.950 | 0.758 | 0.829 | 1.000 |
| one-language (28) | 0.393 | 0.536 | 0.750 | 0.821 | 0.506 | 0.582 | 0.821 |
| other-language-only (14) | 0.429 | 0.500 | 0.786 | 0.786 | 0.510 | 0.576 | 0.786 |
| hu questions (24) | 0.486 | 0.708 | 0.792 | 0.875 | 0.598 | 0.676 | 0.917 |
| en questions (24) | 0.521 | 0.708 | 0.875 | 0.875 | 0.624 | 0.694 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 11, both 2, none 5; in the first five ranked chunks same language 23, other language 11, both 6, none 8.

Retrieval latency of the accuracy run: median 1677 ms, interquartile range 1491 to 1941 ms, p95 2398 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1301 ms, interquartile range 1159 to 1487 ms, p95 1932 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
