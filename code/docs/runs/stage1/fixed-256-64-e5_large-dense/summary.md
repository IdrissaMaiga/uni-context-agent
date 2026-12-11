# Run fixed-256-64-e5_large-dense

Stage stage1. Chunk configuration fixed-256-64, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.483 | 0.583 | 0.635 | 0.750 | 0.547 | 0.604 | 0.750 |
| administrative_processes (12) | 0.417 | 0.583 | 0.667 | 0.750 | 0.529 | 0.582 | 0.750 |
| courses (12) | 0.583 | 0.583 | 0.625 | 0.833 | 0.619 | 0.668 | 0.833 |
| deadlines (12) | 0.333 | 0.417 | 0.500 | 0.583 | 0.404 | 0.446 | 0.583 |
| requirements (12) | 0.597 | 0.750 | 0.750 | 0.833 | 0.637 | 0.721 | 0.833 |
| both-language (20) | 0.608 | 0.850 | 0.900 | 0.950 | 0.717 | 0.797 | 0.950 |
| one-language (28) | 0.393 | 0.393 | 0.446 | 0.607 | 0.426 | 0.467 | 0.607 |
| other-language-only (14) | 0.214 | 0.214 | 0.214 | 0.429 | 0.239 | 0.279 | 0.429 |
| hu questions (24) | 0.569 | 0.667 | 0.729 | 0.833 | 0.634 | 0.693 | 0.833 |
| en questions (24) | 0.396 | 0.500 | 0.542 | 0.667 | 0.460 | 0.516 | 0.667 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 6, both 0, none 12; in the first five ranked chunks same language 27, other language 3, both 0, none 18.

Retrieval latency of the accuracy run: median 2196 ms, interquartile range 1969 to 2378 ms, p95 2645 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1893 ms, interquartile range 1669 to 2058 ms, p95 2326 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
