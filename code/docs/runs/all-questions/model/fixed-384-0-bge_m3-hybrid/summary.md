# Run fixed-384-0-bge_m3-hybrid

Stage all-questions. Chunk configuration fixed-384-0, embedding bge_m3, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.258 | 0.500 | 0.592 | 0.683 | 0.393 | 0.468 | 0.650 |
| administrative_processes (14) | 0.357 | 0.571 | 0.643 | 0.786 | 0.473 | 0.546 | 0.714 |
| courses (16) | 0.188 | 0.375 | 0.406 | 0.563 | 0.296 | 0.368 | 0.500 |
| deadlines (16) | 0.125 | 0.375 | 0.500 | 0.500 | 0.268 | 0.326 | 0.500 |
| requirements (14) | 0.393 | 0.714 | 0.857 | 0.929 | 0.566 | 0.669 | 0.929 |
| both-language (24) | 0.438 | 0.833 | 0.917 | 0.958 | 0.628 | 0.718 | 0.917 |
| one-language (36) | 0.139 | 0.278 | 0.375 | 0.500 | 0.236 | 0.302 | 0.472 |
| other-language-only (18) | 0.056 | 0.167 | 0.167 | 0.278 | 0.126 | 0.162 | 0.278 |
| hu questions (30) | 0.300 | 0.533 | 0.717 | 0.800 | 0.439 | 0.530 | 0.733 |
| en questions (30) | 0.217 | 0.467 | 0.467 | 0.567 | 0.346 | 0.407 | 0.567 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 33, other language 5, both 0, none 22; in the first five ranked chunks same language 31, other language 4, both 0, none 25.

Retrieval latency of the accuracy run: median 1509 ms, interquartile range 1390 to 1653 ms, p95 4249 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1108 ms, interquartile range 989 to 1209 ms, p95 3835 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
