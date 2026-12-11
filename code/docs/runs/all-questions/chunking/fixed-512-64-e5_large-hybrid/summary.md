# Run fixed-512-64-e5_large-hybrid

Stage all-questions. Chunk configuration fixed-512-64, embedding e5_large, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.442 | 0.558 | 0.675 | 0.733 | 0.518 | 0.574 | 0.675 |
| administrative_processes (14) | 0.643 | 0.643 | 0.714 | 0.786 | 0.673 | 0.699 | 0.714 |
| courses (16) | 0.250 | 0.406 | 0.656 | 0.750 | 0.374 | 0.467 | 0.656 |
| deadlines (16) | 0.438 | 0.500 | 0.500 | 0.563 | 0.469 | 0.491 | 0.500 |
| requirements (14) | 0.464 | 0.714 | 0.857 | 0.857 | 0.583 | 0.665 | 0.857 |
| both-language (24) | 0.604 | 0.792 | 0.917 | 0.958 | 0.705 | 0.775 | 0.917 |
| one-language (36) | 0.333 | 0.403 | 0.514 | 0.583 | 0.393 | 0.440 | 0.514 |
| other-language-only (18) | 0.000 | 0.000 | 0.167 | 0.278 | 0.051 | 0.103 | 0.167 |
| hu questions (30) | 0.600 | 0.783 | 0.883 | 0.933 | 0.702 | 0.761 | 0.883 |
| en questions (30) | 0.283 | 0.333 | 0.467 | 0.533 | 0.333 | 0.387 | 0.467 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 37, other language 3, both 0, none 20; in the first five ranked chunks same language 37, other language 3, both 0, none 20.

Retrieval latency of the accuracy run: median 2196 ms, interquartile range 1935 to 2372 ms, p95 3169 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1777 ms, interquartile range 1546 to 1917 ms, p95 2543 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
