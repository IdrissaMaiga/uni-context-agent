# Run fixed-256-64-records-qwen3_4b-dense-rerank512

Stage 3. Chunk configuration fixed-256-64-records, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code e94ff1c272d5 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.753 | 0.875 | 0.896 | 0.896 | 0.798 | 0.838 | 0.917 |
| administrative_processes (12) | 0.917 | 0.917 | 0.917 | 0.917 | 0.917 | 0.917 | 1.000 |
| courses (12) | 0.792 | 0.917 | 1.000 | 1.000 | 0.829 | 0.905 | 1.000 |
| deadlines (12) | 0.583 | 0.667 | 0.667 | 0.667 | 0.625 | 0.636 | 0.667 |
| requirements (12) | 0.722 | 1.000 | 1.000 | 1.000 | 0.819 | 0.894 | 1.000 |
| both-language (20) | 0.833 | 0.950 | 0.950 | 0.950 | 0.867 | 0.905 | 1.000 |
| one-language (28) | 0.696 | 0.821 | 0.857 | 0.857 | 0.748 | 0.790 | 0.857 |
| other-language-only (14) | 0.786 | 0.821 | 0.857 | 0.857 | 0.800 | 0.822 | 0.857 |
| hu questions (24) | 0.715 | 0.854 | 0.875 | 0.875 | 0.760 | 0.812 | 0.917 |
| en questions (24) | 0.792 | 0.896 | 0.917 | 0.917 | 0.835 | 0.864 | 0.917 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 12, both 4, none 4; in the first five ranked chunks same language 20, other language 12, both 11, none 5.

Retrieval latency of the accuracy run: median 2164 ms, interquartile range 2016 to 2294 ms, p95 2536 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1209 ms, interquartile range 1101 to 1318 ms, p95 1499 ms; reranking median 554 ms, interquartile range 486 to 647 ms, p95 753 ms.
