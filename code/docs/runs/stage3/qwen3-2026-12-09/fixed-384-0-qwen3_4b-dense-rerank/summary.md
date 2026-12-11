# Run fixed-384-0-qwen3_4b-dense-rerank

Stage 3. Chunk configuration fixed-384-0, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 696bc3eab251 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.667 | 0.729 | 0.760 | 0.813 | 0.702 | 0.732 | 0.771 |
| administrative_processes (12) | 0.583 | 0.667 | 0.750 | 0.833 | 0.654 | 0.696 | 0.750 |
| courses (12) | 0.500 | 0.583 | 0.625 | 0.750 | 0.541 | 0.608 | 0.667 |
| deadlines (12) | 0.583 | 0.667 | 0.667 | 0.667 | 0.611 | 0.625 | 0.667 |
| requirements (12) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (20) | 0.750 | 0.850 | 0.900 | 0.950 | 0.809 | 0.843 | 0.900 |
| one-language (28) | 0.607 | 0.643 | 0.661 | 0.714 | 0.625 | 0.654 | 0.679 |
| other-language-only (14) | 0.571 | 0.607 | 0.607 | 0.714 | 0.589 | 0.627 | 0.643 |
| hu questions (24) | 0.667 | 0.729 | 0.750 | 0.792 | 0.695 | 0.722 | 0.750 |
| en questions (24) | 0.667 | 0.729 | 0.771 | 0.833 | 0.708 | 0.743 | 0.792 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 22, other language 9, both 6, none 11; in the first five ranked chunks same language 17, other language 10, both 9, none 12.

Retrieval latency of the accuracy run: median 2808 ms, interquartile range 2383 to 3802 ms, p95 6617 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1795 ms, interquartile range 1330 to 2819 ms, p95 5363 ms; reranking median 592 ms, interquartile range 536 to 723 ms, p95 883 ms.
