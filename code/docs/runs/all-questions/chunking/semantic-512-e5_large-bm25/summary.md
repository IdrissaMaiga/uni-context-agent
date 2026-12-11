# Run semantic-512-e5_large-bm25

Stage all-questions. Chunk configuration semantic-512, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.233 | 0.400 | 0.467 | 0.500 | 0.318 | 0.363 | 0.517 |
| administrative_processes (14) | 0.286 | 0.500 | 0.571 | 0.643 | 0.383 | 0.445 | 0.643 |
| courses (16) | 0.125 | 0.250 | 0.313 | 0.313 | 0.203 | 0.231 | 0.375 |
| deadlines (16) | 0.125 | 0.375 | 0.438 | 0.438 | 0.234 | 0.285 | 0.438 |
| requirements (14) | 0.429 | 0.500 | 0.571 | 0.643 | 0.480 | 0.520 | 0.643 |
| both-language (24) | 0.375 | 0.583 | 0.625 | 0.708 | 0.472 | 0.530 | 0.708 |
| one-language (36) | 0.139 | 0.278 | 0.361 | 0.361 | 0.215 | 0.251 | 0.389 |
| other-language-only (18) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (30) | 0.300 | 0.500 | 0.600 | 0.667 | 0.417 | 0.478 | 0.700 |
| en questions (30) | 0.167 | 0.300 | 0.333 | 0.333 | 0.219 | 0.248 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 31, other language 0, both 0, none 29; in the first five ranked chunks same language 28, other language 0, both 0, none 32.

Retrieval latency of the accuracy run: median 2183 ms, interquartile range 1845 to 2393 ms, p95 3034 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 1 ms, p95 1 ms; dense (query embedding and search) median 1838 ms, interquartile range 1466 to 2052 ms, p95 2657 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
