# Run fixed-512-64-qwen3_4b-dense-rerank512

Stage 3. Chunk configuration fixed-512-64, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.740 | 0.813 | 0.833 | 0.833 | 0.769 | 0.792 | 0.833 |
| administrative_processes (12) | 0.833 | 0.917 | 0.917 | 0.917 | 0.875 | 0.886 | 0.917 |
| courses (12) | 0.667 | 0.750 | 0.833 | 0.833 | 0.700 | 0.746 | 0.833 |
| deadlines (12) | 0.583 | 0.583 | 0.583 | 0.583 | 0.583 | 0.583 | 0.583 |
| requirements (12) | 0.875 | 1.000 | 1.000 | 1.000 | 0.917 | 0.954 | 1.000 |
| both-language (20) | 0.825 | 0.950 | 0.950 | 0.950 | 0.875 | 0.904 | 0.950 |
| one-language (28) | 0.679 | 0.714 | 0.750 | 0.750 | 0.693 | 0.713 | 0.750 |
| other-language-only (14) | 0.643 | 0.679 | 0.714 | 0.714 | 0.657 | 0.675 | 0.714 |
| hu questions (24) | 0.750 | 0.813 | 0.833 | 0.833 | 0.779 | 0.797 | 0.833 |
| en questions (24) | 0.729 | 0.813 | 0.833 | 0.833 | 0.758 | 0.787 | 0.833 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 26, other language 10, both 4, none 8; in the first five ranked chunks same language 20, other language 10, both 10, none 8.

Retrieval latency of the accuracy run: median 2727 ms, interquartile range 2496 to 3169 ms, p95 3511 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1340 ms, interquartile range 1254 to 1576 ms, p95 1866 ms; reranking median 831 ms, interquartile range 716 to 951 ms, p95 1264 ms.
