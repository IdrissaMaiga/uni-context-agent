# Run fixed-384-0-e5_large-dense-xl-both

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 043fbc74075e with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.467 | 0.583 | 0.617 | 0.675 | 0.533 | 0.569 | 0.667 |
| administrative_processes (14) | 0.357 | 0.500 | 0.643 | 0.714 | 0.452 | 0.516 | 0.714 |
| courses (16) | 0.313 | 0.375 | 0.375 | 0.531 | 0.353 | 0.401 | 0.438 |
| deadlines (16) | 0.500 | 0.625 | 0.625 | 0.625 | 0.563 | 0.579 | 0.688 |
| requirements (14) | 0.714 | 0.857 | 0.857 | 0.857 | 0.786 | 0.804 | 0.857 |
| both-language (24) | 0.667 | 0.792 | 0.875 | 0.875 | 0.743 | 0.776 | 0.875 |
| one-language (36) | 0.333 | 0.444 | 0.444 | 0.542 | 0.393 | 0.431 | 0.528 |
| other-language-only (18) | 0.333 | 0.444 | 0.444 | 0.500 | 0.380 | 0.413 | 0.444 |
| hu questions (30) | 0.467 | 0.567 | 0.600 | 0.683 | 0.535 | 0.572 | 0.700 |
| en questions (30) | 0.467 | 0.600 | 0.633 | 0.667 | 0.531 | 0.566 | 0.633 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 23, other language 8, both 9, none 20; in the first five ranked chunks same language 13, other language 12, both 12, none 23.

Cross-lingual query of the chat on for questions in hu and en, translated by z-ai/glm-5.3-flash. 0 of the 80 translations equalled the question, so those questions were retrieved by their own query alone.

Retrieval latency of the accuracy run: median 4472 ms, interquartile range 3711 to 5022 ms, p95 6457 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2058 ms, interquartile range 1426 to 2761 ms, p95 3838 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; translation median 1658 ms, interquartile range 1043 to 2025 ms, p95 3031 ms.
