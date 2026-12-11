# Run fixed-384-0-qwen3_4b-dense

Stage calibration. Chunk configuration fixed-384-0, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 696bc3eab251 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.417 | 0.583 | 0.667 | 0.792 | 0.503 | 0.588 | 0.792 |
| administrative_processes (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| courses (4) | 0.250 | 0.500 | 0.750 | 0.875 | 0.348 | 0.524 | 0.875 |
| deadlines (4) | 0.000 | 0.250 | 0.250 | 0.500 | 0.161 | 0.241 | 0.500 |
| requirements (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (4) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| one-language (8) | 0.125 | 0.375 | 0.500 | 0.688 | 0.254 | 0.383 | 0.688 |
| other-language-only (4) | 0.250 | 0.625 | 0.625 | 0.875 | 0.411 | 0.554 | 0.875 |
| hu questions (6) | 0.333 | 0.417 | 0.583 | 0.667 | 0.399 | 0.475 | 0.667 |
| en questions (6) | 0.500 | 0.750 | 0.750 | 0.917 | 0.607 | 0.702 | 0.917 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 3, both 0, none 3; in the first five ranked chunks same language 4, other language 2, both 1, none 5.

Retrieval latency of the accuracy run: median 3170 ms, interquartile range 2207 to 6698 ms, p95 8612 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2696 ms, interquartile range 1724 to 6331 ms, p95 8054 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
