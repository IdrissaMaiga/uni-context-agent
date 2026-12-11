# Run fixed-384-0-e5_large-hybrid-k20

Stage all-questions. Chunk configuration fixed-384-0, embedding e5_large, method hybrid, reranking off, k = 20, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.358 | 0.483 | 0.550 | 0.617 | 0.428 | 0.482 | 0.617 |
| administrative_processes (14) | 0.500 | 0.643 | 0.714 | 0.714 | 0.574 | 0.608 | 0.714 |
| courses (16) | 0.125 | 0.250 | 0.375 | 0.500 | 0.195 | 0.286 | 0.500 |
| deadlines (16) | 0.375 | 0.438 | 0.500 | 0.500 | 0.419 | 0.439 | 0.500 |
| requirements (14) | 0.464 | 0.643 | 0.643 | 0.786 | 0.560 | 0.628 | 0.786 |
| both-language (24) | 0.563 | 0.792 | 0.833 | 0.917 | 0.682 | 0.747 | 0.917 |
| one-language (36) | 0.222 | 0.278 | 0.361 | 0.417 | 0.259 | 0.305 | 0.417 |
| other-language-only (18) | 0.000 | 0.000 | 0.056 | 0.111 | 0.018 | 0.039 | 0.111 |
| hu questions (30) | 0.467 | 0.633 | 0.733 | 0.800 | 0.556 | 0.626 | 0.800 |
| en questions (30) | 0.250 | 0.333 | 0.367 | 0.433 | 0.300 | 0.338 | 0.433 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 34, other language 2, both 0, none 24; in the first five ranked chunks same language 30, other language 1, both 0, none 29.

Retrieval latency of the accuracy run: median 2134 ms, interquartile range 1777 to 2652 ms, p95 6095 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1704 ms, interquartile range 1329 to 2130 ms, p95 5775 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
