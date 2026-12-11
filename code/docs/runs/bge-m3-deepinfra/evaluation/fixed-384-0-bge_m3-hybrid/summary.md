# Run fixed-384-0-bge_m3-hybrid

Stage bge-m3-deepinfra. Chunk configuration fixed-384-0, embedding bge_m3, method hybrid, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code f9c6622d7b27 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.302 | 0.542 | 0.604 | 0.698 | 0.430 | 0.500 | 0.656 |
| administrative_processes (12) | 0.333 | 0.500 | 0.583 | 0.750 | 0.440 | 0.512 | 0.667 |
| courses (12) | 0.250 | 0.500 | 0.500 | 0.625 | 0.383 | 0.445 | 0.542 |
| deadlines (12) | 0.167 | 0.417 | 0.500 | 0.500 | 0.299 | 0.349 | 0.500 |
| requirements (12) | 0.458 | 0.750 | 0.833 | 0.917 | 0.598 | 0.691 | 0.917 |
| both-language (20) | 0.475 | 0.850 | 0.900 | 0.950 | 0.650 | 0.734 | 0.900 |
| one-language (28) | 0.179 | 0.321 | 0.393 | 0.518 | 0.273 | 0.332 | 0.482 |
| other-language-only (14) | 0.071 | 0.214 | 0.214 | 0.357 | 0.162 | 0.208 | 0.357 |
| hu questions (24) | 0.375 | 0.583 | 0.708 | 0.771 | 0.490 | 0.559 | 0.688 |
| en questions (24) | 0.229 | 0.500 | 0.500 | 0.625 | 0.371 | 0.440 | 0.625 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 26, other language 5, both 0, none 17; in the first five ranked chunks same language 25, other language 4, both 0, none 19.

Retrieval latency of the accuracy run: median 1438 ms, interquartile range 1340 to 1549 ms, p95 1913 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1056 ms, interquartile range 969 to 1165 ms, p95 1522 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
