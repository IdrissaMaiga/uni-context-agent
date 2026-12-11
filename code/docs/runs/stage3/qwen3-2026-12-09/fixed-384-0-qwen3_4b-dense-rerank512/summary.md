# Run fixed-384-0-qwen3_4b-dense-rerank

Stage 3. Chunk configuration fixed-384-0, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd5c65a94b26 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.604 | 0.771 | 0.802 | 0.813 | 0.680 | 0.725 | 0.813 |
| administrative_processes (12) | 0.583 | 0.833 | 0.833 | 0.833 | 0.708 | 0.741 | 0.833 |
| courses (12) | 0.542 | 0.667 | 0.708 | 0.750 | 0.572 | 0.646 | 0.750 |
| deadlines (12) | 0.583 | 0.667 | 0.667 | 0.667 | 0.625 | 0.636 | 0.667 |
| requirements (12) | 0.708 | 0.917 | 1.000 | 1.000 | 0.813 | 0.876 | 1.000 |
| both-language (20) | 0.725 | 0.950 | 0.950 | 0.950 | 0.825 | 0.867 | 0.950 |
| one-language (28) | 0.518 | 0.643 | 0.696 | 0.714 | 0.576 | 0.623 | 0.714 |
| other-language-only (14) | 0.536 | 0.607 | 0.714 | 0.714 | 0.568 | 0.625 | 0.714 |
| hu questions (24) | 0.625 | 0.771 | 0.771 | 0.792 | 0.694 | 0.722 | 0.792 |
| en questions (24) | 0.583 | 0.771 | 0.833 | 0.833 | 0.665 | 0.728 | 0.833 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 25, other language 10, both 4, none 9; in the first five ranked chunks same language 16, other language 10, both 12, none 10.

Retrieval latency of the accuracy run: median 2351 ms, interquartile range 2074 to 4539 ms, p95 6425 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1318 ms, interquartile range 1119 to 3264 ms, p95 5566 ms; reranking median 620 ms, interquartile range 509 to 686 ms, p95 896 ms.
