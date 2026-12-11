# Run fixed-384-0-qwen3_4b-hybrid

Stage calibration. Chunk configuration fixed-384-0, embedding qwen3_4b, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.250 | 0.500 | 0.667 | 0.875 | 0.398 | 0.533 | 0.792 |
| administrative_processes (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| courses (4) | 0.000 | 0.500 | 0.750 | 0.875 | 0.206 | 0.435 | 0.875 |
| deadlines (4) | 0.250 | 0.250 | 0.250 | 0.750 | 0.313 | 0.409 | 0.500 |
| requirements (2) | 0.500 | 0.500 | 1.000 | 1.000 | 0.600 | 0.693 | 1.000 |
| both-language (4) | 0.500 | 0.750 | 1.000 | 1.000 | 0.675 | 0.754 | 1.000 |
| one-language (8) | 0.125 | 0.375 | 0.500 | 0.813 | 0.260 | 0.422 | 0.688 |
| other-language-only (4) | 0.000 | 0.250 | 0.375 | 0.625 | 0.161 | 0.289 | 0.625 |
| hu questions (6) | 0.167 | 0.500 | 0.750 | 1.000 | 0.356 | 0.539 | 0.833 |
| en questions (6) | 0.333 | 0.500 | 0.583 | 0.750 | 0.440 | 0.526 | 0.750 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 7, other language 2, both 0, none 3; in the first five ranked chunks same language 6, other language 1, both 0, none 5.

Retrieval latency of the accuracy run: median 1981 ms, interquartile range 1642 to 7765 ms, p95 18680 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1462 ms, interquartile range 1200 to 7448 ms, p95 18135 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
