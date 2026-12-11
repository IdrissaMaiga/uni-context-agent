# Run fixed-384-0-e5_large-dense-xl-both

Stage translation. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 043fbc74075e with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.583 | 0.625 | 0.646 | 0.698 | 0.612 | 0.633 | 0.688 |
| administrative_processes (12) | 0.417 | 0.500 | 0.583 | 0.667 | 0.479 | 0.524 | 0.667 |
| courses (12) | 0.417 | 0.500 | 0.500 | 0.625 | 0.470 | 0.509 | 0.583 |
| deadlines (12) | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 |
| requirements (12) | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 |
| both-language (20) | 0.800 | 0.800 | 0.850 | 0.850 | 0.813 | 0.822 | 0.850 |
| one-language (28) | 0.429 | 0.500 | 0.500 | 0.589 | 0.469 | 0.499 | 0.571 |
| other-language-only (14) | 0.429 | 0.500 | 0.500 | 0.536 | 0.452 | 0.475 | 0.500 |
| hu questions (24) | 0.583 | 0.625 | 0.625 | 0.708 | 0.617 | 0.638 | 0.708 |
| en questions (24) | 0.583 | 0.625 | 0.667 | 0.688 | 0.608 | 0.628 | 0.667 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 18, other language 7, both 8, none 15; in the first five ranked chunks same language 11, other language 10, both 10, none 17.

Cross-lingual query of the chat on for questions in hu and en, translated by z-ai/glm-5.3-flash. 0 of the 58 translations equalled the question, so those questions were retrieved by their own query alone.

Retrieval latency of the accuracy run: median 4678 ms, interquartile range 4084 to 5248 ms, p95 6497 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2331 ms, interquartile range 1921 to 3075 ms, p95 4295 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; translation median 1783 ms, interquartile range 1411 to 2338 ms, p95 3104 ms.
