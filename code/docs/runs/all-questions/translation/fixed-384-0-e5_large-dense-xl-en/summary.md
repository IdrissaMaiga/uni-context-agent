# Run fixed-384-0-e5_large-dense-xl-en

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 043fbc74075e with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.467 | 0.600 | 0.658 | 0.700 | 0.533 | 0.577 | 0.692 |
| administrative_processes (14) | 0.286 | 0.643 | 0.714 | 0.714 | 0.431 | 0.501 | 0.714 |
| courses (16) | 0.375 | 0.375 | 0.406 | 0.500 | 0.375 | 0.416 | 0.469 |
| deadlines (16) | 0.438 | 0.625 | 0.688 | 0.750 | 0.544 | 0.594 | 0.750 |
| requirements (14) | 0.786 | 0.786 | 0.857 | 0.857 | 0.804 | 0.816 | 0.857 |
| both-language (24) | 0.625 | 0.792 | 0.875 | 0.875 | 0.706 | 0.748 | 0.875 |
| one-language (36) | 0.361 | 0.472 | 0.514 | 0.583 | 0.418 | 0.463 | 0.569 |
| other-language-only (18) | 0.333 | 0.444 | 0.500 | 0.528 | 0.400 | 0.434 | 0.528 |
| hu questions (30) | 0.433 | 0.600 | 0.650 | 0.717 | 0.508 | 0.564 | 0.700 |
| en questions (30) | 0.500 | 0.600 | 0.667 | 0.683 | 0.558 | 0.590 | 0.683 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 26, other language 9, both 5, none 20; in the first five ranked chunks same language 20, other language 10, both 9, none 21.

Cross-lingual query of the chat on for questions in en, translated by z-ai/glm-5.3-flash. 0 of the 40 translations equalled the question, so those questions were retrieved by their own query alone.

Retrieval latency of the accuracy run: median 3752 ms, interquartile range 2744 to 4961 ms, p95 6407 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 2321 ms, interquartile range 1653 to 2949 ms, p95 3925 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; translation median 1951 ms, interquartile range 1484 to 2772 ms, p95 3605 ms.
