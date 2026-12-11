# Run fixed-384-0-e5_large-bm25-rerank

Stage calibration. Chunk configuration fixed-384-0, embedding e5_large, method bm25, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.250 | 0.375 | 0.417 | 0.500 | 0.301 | 0.365 | 0.417 |
| administrative_processes (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| courses (4) | 0.000 | 0.125 | 0.250 | 0.250 | 0.000 | 0.111 | 0.250 |
| deadlines (4) | 0.250 | 0.250 | 0.250 | 0.500 | 0.278 | 0.325 | 0.250 |
| requirements (2) | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 | 0.500 |
| both-language (4) | 0.500 | 0.750 | 0.750 | 0.750 | 0.625 | 0.658 | 0.750 |
| one-language (8) | 0.125 | 0.188 | 0.250 | 0.375 | 0.139 | 0.218 | 0.250 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (6) | 0.167 | 0.417 | 0.500 | 0.667 | 0.269 | 0.396 | 0.500 |
| en questions (6) | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 4, other language 0, both 0, none 8; in the first five ranked chunks same language 4, other language 0, both 0, none 8.

Retrieval latency of the accuracy run: median 2961 ms, interquartile range 2517 to 5226 ms, p95 11438 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 2 ms; dense (query embedding and search) median 1706 ms, interquartile range 1458 to 3953 ms, p95 9251 ms; reranking median 606 ms, interquartile range 558 to 671 ms, p95 1266 ms.
