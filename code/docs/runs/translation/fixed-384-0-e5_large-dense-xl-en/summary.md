# Run fixed-384-0-e5_large-dense-xl-en

Stage translation. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 043fbc74075e with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.563 | 0.646 | 0.667 | 0.677 | 0.601 | 0.621 | 0.677 |
| administrative_processes (12) | 0.333 | 0.583 | 0.667 | 0.667 | 0.447 | 0.501 | 0.667 |
| courses (12) | 0.500 | 0.500 | 0.500 | 0.542 | 0.500 | 0.513 | 0.542 |
| deadlines (12) | 0.583 | 0.667 | 0.667 | 0.667 | 0.625 | 0.636 | 0.667 |
| requirements (12) | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 | 0.833 |
| both-language (20) | 0.700 | 0.800 | 0.850 | 0.850 | 0.752 | 0.776 | 0.850 |
| one-language (28) | 0.464 | 0.536 | 0.536 | 0.554 | 0.494 | 0.510 | 0.554 |
| other-language-only (14) | 0.429 | 0.500 | 0.500 | 0.500 | 0.464 | 0.474 | 0.500 |
| hu questions (24) | 0.542 | 0.667 | 0.667 | 0.688 | 0.590 | 0.616 | 0.688 |
| en questions (24) | 0.583 | 0.625 | 0.667 | 0.667 | 0.612 | 0.626 | 0.667 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 20, other language 7, both 5, none 16; in the first five ranked chunks same language 17, other language 8, both 7, none 16.

Cross-lingual query of the chat on for questions in en, translated by z-ai/glm-5.3-flash. 0 of the 29 translations equalled the question, so those questions were retrieved by their own query alone.

Retrieval latency of the accuracy run: median 3865 ms, interquartile range 2981 to 5565 ms, p95 6550 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2462 ms, interquartile range 2032 to 3000 ms, p95 3840 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; translation median 2397 ms, interquartile range 1730 to 2944 ms, p95 3612 ms.
