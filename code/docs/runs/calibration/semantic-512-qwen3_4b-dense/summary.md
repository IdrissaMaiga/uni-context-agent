# Run semantic-512-qwen3_4b-dense

Stage calibration. Chunk configuration semantic-512, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.417 | 0.917 | 1.000 | 1.000 | 0.656 | 0.743 | 1.000 |
| administrative_processes (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.667 | 0.750 | 1.000 |
| courses (4) | 0.250 | 0.750 | 1.000 | 1.000 | 0.550 | 0.662 | 1.000 |
| deadlines (4) | 0.250 | 1.000 | 1.000 | 1.000 | 0.583 | 0.690 | 1.000 |
| requirements (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.833 | 0.875 | 1.000 |
| one-language (8) | 0.250 | 0.875 | 1.000 | 1.000 | 0.567 | 0.676 | 1.000 |
| other-language-only (4) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| hu questions (6) | 0.333 | 0.833 | 1.000 | 1.000 | 0.589 | 0.691 | 1.000 |
| en questions (6) | 0.500 | 1.000 | 1.000 | 1.000 | 0.722 | 0.794 | 1.000 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 8, other language 4, both 0, none 0; in the first five ranked chunks same language 8, other language 4, both 0, none 0.

Retrieval latency of the accuracy run: median 2005 ms, interquartile range 1557 to 2858 ms, p95 5285 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1460 ms, interquartile range 1199 to 2115 ms, p95 3934 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
