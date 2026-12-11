# Run fixed-512-64-qwen3_4b-dense

Stage calibration. Chunk configuration fixed-512-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5f1d645b9cf7 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.500 | 0.750 | 0.917 | 0.917 | 0.653 | 0.719 | 0.917 |
| administrative_processes (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (4) | 0.250 | 0.500 | 1.000 | 1.000 | 0.458 | 0.590 | 1.000 |
| deadlines (4) | 0.500 | 0.750 | 0.750 | 0.750 | 0.625 | 0.658 | 0.750 |
| requirements (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| both-language (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.875 | 0.908 | 1.000 |
| one-language (8) | 0.375 | 0.625 | 0.875 | 0.875 | 0.542 | 0.624 | 0.875 |
| other-language-only (4) | 0.500 | 0.750 | 1.000 | 1.000 | 0.688 | 0.765 | 1.000 |
| hu questions (6) | 0.500 | 0.667 | 0.833 | 0.833 | 0.597 | 0.655 | 0.833 |
| en questions (6) | 0.500 | 0.833 | 1.000 | 1.000 | 0.708 | 0.782 | 1.000 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 7, other language 4, both 0, none 1; in the first five ranked chunks same language 6, other language 4, both 1, none 1.

Retrieval latency of the accuracy run: median 5512 ms, interquartile range 4756 to 6154 ms, p95 6755 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 5031 ms, interquartile range 4228 to 5682 ms, p95 6366 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
