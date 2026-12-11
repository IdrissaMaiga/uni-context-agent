# Run fixed-384-0-e5_large-dense-xl-both

Stage calibration. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.000 | 0.417 | 0.500 | 0.583 | 0.215 | 0.313 | 0.583 |
| administrative_processes (2) | 0.000 | 0.500 | 1.000 | 1.000 | 0.292 | 0.465 | 1.000 |
| courses (4) | 0.000 | 0.000 | 0.000 | 0.250 | 0.000 | 0.075 | 0.000 |
| deadlines (4) | 0.000 | 0.500 | 0.500 | 0.500 | 0.250 | 0.315 | 0.750 |
| requirements (2) | 0.000 | 1.000 | 1.000 | 1.000 | 0.500 | 0.631 | 1.000 |
| both-language (4) | 0.000 | 0.750 | 1.000 | 1.000 | 0.396 | 0.548 | 1.000 |
| one-language (8) | 0.000 | 0.250 | 0.250 | 0.375 | 0.125 | 0.195 | 0.375 |
| other-language-only (4) | 0.000 | 0.250 | 0.250 | 0.375 | 0.125 | 0.195 | 0.250 |
| hu questions (6) | 0.000 | 0.333 | 0.500 | 0.583 | 0.208 | 0.307 | 0.667 |
| en questions (6) | 0.000 | 0.500 | 0.500 | 0.583 | 0.222 | 0.319 | 0.500 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 5, other language 1, both 1, none 5; in the first five ranked chunks same language 2, other language 2, both 2, none 6.

Cross-lingual query of the chat on for questions in hu and en, translated by z-ai/glm-5.3-flash. 0 of the 22 translations equalled the question, so those questions were retrieved by their own query alone.

Retrieval latency of the accuracy run: median 3353 ms, interquartile range 2855 to 3768 ms, p95 4821 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1401 ms, interquartile range 1287 to 1682 ms, p95 2185 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; translation median 1003 ms, interquartile range 763 to 1607 ms, p95 2136 ms.
