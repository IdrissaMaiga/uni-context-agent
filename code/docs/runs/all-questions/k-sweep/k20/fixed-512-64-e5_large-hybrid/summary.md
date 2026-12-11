# Run fixed-512-64-e5_large-hybrid-k20

Stage all-questions. Chunk configuration fixed-512-64, embedding e5_large, method hybrid, reranking off, k = 20, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.442 | 0.558 | 0.617 | 0.717 | 0.514 | 0.567 | 0.633 |
| administrative_processes (14) | 0.643 | 0.643 | 0.714 | 0.786 | 0.670 | 0.696 | 0.714 |
| courses (16) | 0.250 | 0.406 | 0.500 | 0.688 | 0.355 | 0.441 | 0.563 |
| deadlines (16) | 0.438 | 0.500 | 0.500 | 0.563 | 0.469 | 0.491 | 0.500 |
| requirements (14) | 0.464 | 0.714 | 0.786 | 0.857 | 0.589 | 0.669 | 0.786 |
| both-language (24) | 0.604 | 0.792 | 0.875 | 0.958 | 0.707 | 0.775 | 0.875 |
| one-language (36) | 0.333 | 0.403 | 0.444 | 0.556 | 0.385 | 0.428 | 0.472 |
| other-language-only (18) | 0.000 | 0.000 | 0.056 | 0.222 | 0.038 | 0.080 | 0.111 |
| hu questions (30) | 0.600 | 0.783 | 0.867 | 0.933 | 0.704 | 0.764 | 0.867 |
| en questions (30) | 0.283 | 0.333 | 0.367 | 0.500 | 0.323 | 0.370 | 0.400 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 36, other language 2, both 0, none 22; in the first five ranked chunks same language 36, other language 1, both 0, none 23.

Retrieval latency of the accuracy run: median 2087 ms, interquartile range 1808 to 2523 ms, p95 3527 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1597 ms, interquartile range 1344 to 2097 ms, p95 2981 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
