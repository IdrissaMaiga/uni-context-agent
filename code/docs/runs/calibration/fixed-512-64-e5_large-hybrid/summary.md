# Run fixed-512-64-e5_large-hybrid

Stage calibration. Chunk configuration fixed-512-64, embedding e5_large, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.333 | 0.583 | 0.667 | 0.667 | 0.438 | 0.494 | 0.667 |
| administrative_processes (2) | 0.500 | 0.500 | 1.000 | 1.000 | 0.625 | 0.715 | 1.000 |
| courses (4) | 0.250 | 0.500 | 0.500 | 0.500 | 0.333 | 0.375 | 0.500 |
| deadlines (4) | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 |
| requirements (2) | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.500 | 1.000 |
| both-language (4) | 0.250 | 0.750 | 1.000 | 1.000 | 0.479 | 0.608 | 1.000 |
| one-language (8) | 0.375 | 0.500 | 0.500 | 0.500 | 0.417 | 0.438 | 0.500 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (6) | 0.500 | 0.833 | 1.000 | 1.000 | 0.653 | 0.738 | 1.000 |
| en questions (6) | 0.167 | 0.333 | 0.333 | 0.333 | 0.222 | 0.250 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 8, other language 0, both 0, none 4; in the first five ranked chunks same language 8, other language 0, both 0, none 4.

Retrieval latency of the accuracy run: median 1896 ms, interquartile range 1720 to 2257 ms, p95 6162 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 2 ms; dense (query embedding and search) median 1436 ms, interquartile range 1221 to 1697 ms, p95 5439 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
