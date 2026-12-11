# Run semantic-512-e5_large-bm25

Stage stage1. Chunk configuration semantic-512, embedding e5_large, method bm25, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.271 | 0.396 | 0.479 | 0.521 | 0.346 | 0.388 | 0.521 |
| administrative_processes (12) | 0.333 | 0.500 | 0.583 | 0.667 | 0.419 | 0.478 | 0.667 |
| courses (12) | 0.167 | 0.250 | 0.333 | 0.333 | 0.229 | 0.255 | 0.333 |
| deadlines (12) | 0.083 | 0.333 | 0.417 | 0.417 | 0.201 | 0.255 | 0.417 |
| requirements (12) | 0.500 | 0.500 | 0.583 | 0.667 | 0.533 | 0.565 | 0.667 |
| both-language (20) | 0.450 | 0.600 | 0.650 | 0.750 | 0.534 | 0.586 | 0.750 |
| one-language (28) | 0.143 | 0.250 | 0.357 | 0.357 | 0.211 | 0.247 | 0.357 |
| other-language-only (14) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (24) | 0.333 | 0.500 | 0.625 | 0.708 | 0.445 | 0.508 | 0.708 |
| en questions (24) | 0.208 | 0.292 | 0.333 | 0.333 | 0.247 | 0.268 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 0, both 0, none 23; in the first five ranked chunks same language 23, other language 0, both 0, none 25.

Retrieval latency of the accuracy run: median 2217 ms, interquartile range 1893 to 2384 ms, p95 2710 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 1 ms; dense (query embedding and search) median 1896 ms, interquartile range 1570 to 2055 ms, p95 2426 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
