# Run structure-512-64-e5_large-dense

Stage calibration. Chunk configuration structure-512-64, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.333 | 0.542 | 0.625 | 0.708 | 0.431 | 0.508 | 0.708 |
| administrative_processes (2) | 0.000 | 1.000 | 1.000 | 1.000 | 0.417 | 0.565 | 1.000 |
| courses (4) | 0.000 | 0.125 | 0.125 | 0.375 | 0.036 | 0.146 | 0.375 |
| deadlines (4) | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 | 0.750 |
| requirements (2) | 0.500 | 0.500 | 1.000 | 1.000 | 0.600 | 0.693 | 1.000 |
| both-language (4) | 0.250 | 0.750 | 1.000 | 1.000 | 0.508 | 0.629 | 1.000 |
| one-language (8) | 0.375 | 0.438 | 0.438 | 0.563 | 0.393 | 0.448 | 0.563 |
| other-language-only (4) | 0.250 | 0.250 | 0.250 | 0.250 | 0.250 | 0.250 | 0.250 |
| hu questions (6) | 0.333 | 0.583 | 0.750 | 0.917 | 0.474 | 0.600 | 0.917 |
| en questions (6) | 0.333 | 0.500 | 0.500 | 0.500 | 0.389 | 0.417 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 7, other language 1, both 0, none 4; in the first five ranked chunks same language 6, other language 1, both 0, none 5.

Retrieval latency of the accuracy run: median 2047 ms, interquartile range 1702 to 2422 ms, p95 2877 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1719 ms, interquartile range 1376 to 1940 ms, p95 2506 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
