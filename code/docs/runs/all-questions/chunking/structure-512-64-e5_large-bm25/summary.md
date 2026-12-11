# Run structure-512-64-e5_large-bm25

Stage all-questions. Chunk configuration structure-512-64, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.250 | 0.417 | 0.483 | 0.558 | 0.336 | 0.402 | 0.533 |
| administrative_processes (14) | 0.357 | 0.357 | 0.500 | 0.714 | 0.421 | 0.488 | 0.643 |
| courses (16) | 0.156 | 0.313 | 0.313 | 0.344 | 0.196 | 0.265 | 0.313 |
| deadlines (16) | 0.063 | 0.375 | 0.500 | 0.500 | 0.229 | 0.297 | 0.500 |
| requirements (14) | 0.464 | 0.643 | 0.643 | 0.714 | 0.534 | 0.591 | 0.714 |
| both-language (24) | 0.479 | 0.625 | 0.708 | 0.833 | 0.565 | 0.636 | 0.792 |
| one-language (36) | 0.097 | 0.278 | 0.333 | 0.375 | 0.184 | 0.245 | 0.361 |
| other-language-only (18) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (30) | 0.283 | 0.567 | 0.633 | 0.783 | 0.428 | 0.531 | 0.733 |
| en questions (30) | 0.217 | 0.267 | 0.333 | 0.333 | 0.244 | 0.273 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 31, other language 0, both 0, none 29; in the first five ranked chunks same language 28, other language 0, both 0, none 32.

Retrieval latency of the accuracy run: median 2193 ms, interquartile range 1926 to 2400 ms, p95 2769 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 2 ms; dense (query embedding and search) median 1817 ms, interquartile range 1598 to 2042 ms, p95 2459 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
