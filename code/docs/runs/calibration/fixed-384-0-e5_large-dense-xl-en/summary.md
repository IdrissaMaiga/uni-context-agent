# Run fixed-384-0-e5_large-dense-xl-en

Stage calibration. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.083 | 0.417 | 0.625 | 0.792 | 0.260 | 0.401 | 0.750 |
| administrative_processes (2) | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.500 | 1.000 |
| courses (4) | 0.000 | 0.000 | 0.125 | 0.375 | 0.000 | 0.125 | 0.250 |
| deadlines (4) | 0.000 | 0.500 | 0.750 | 1.000 | 0.300 | 0.468 | 1.000 |
| requirements (2) | 0.500 | 0.500 | 1.000 | 1.000 | 0.625 | 0.715 | 1.000 |
| both-language (4) | 0.250 | 0.750 | 1.000 | 1.000 | 0.479 | 0.608 | 1.000 |
| one-language (8) | 0.000 | 0.250 | 0.438 | 0.688 | 0.150 | 0.297 | 0.625 |
| other-language-only (4) | 0.000 | 0.250 | 0.500 | 0.625 | 0.175 | 0.294 | 0.625 |
| hu questions (6) | 0.000 | 0.333 | 0.583 | 0.833 | 0.181 | 0.355 | 0.750 |
| en questions (6) | 0.167 | 0.500 | 0.667 | 0.750 | 0.339 | 0.446 | 0.750 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 2, both 0, none 4; in the first five ranked chunks same language 3, other language 2, both 2, none 5.

Cross-lingual query of the chat on for questions in en, translated by z-ai/glm-5.3-flash. 0 of the 11 translations equalled the question, so those questions were retrieved by their own query alone.

Retrieval latency of the accuracy run: median 3262 ms, interquartile range 1930 to 4036 ms, p95 4883 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1400 ms, interquartile range 1164 to 1974 ms, p95 4318 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; translation median 1450 ms, interquartile range 976 to 1795 ms, p95 2128 ms.
