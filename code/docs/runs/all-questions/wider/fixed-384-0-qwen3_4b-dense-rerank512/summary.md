# Run fixed-384-0-qwen3_4b-dense-rerank

Stage all-questions. Chunk configuration fixed-384-0, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b_512, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd5c65a94b26 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.617 | 0.775 | 0.800 | 0.808 | 0.674 | 0.727 | 0.808 |
| administrative_processes (14) | 0.643 | 0.857 | 0.857 | 0.857 | 0.750 | 0.778 | 0.857 |
| courses (16) | 0.594 | 0.719 | 0.750 | 0.781 | 0.585 | 0.692 | 0.781 |
| deadlines (16) | 0.500 | 0.625 | 0.625 | 0.625 | 0.552 | 0.571 | 0.625 |
| requirements (14) | 0.750 | 0.929 | 1.000 | 1.000 | 0.839 | 0.893 | 1.000 |
| both-language (24) | 0.771 | 0.958 | 0.958 | 0.958 | 0.854 | 0.889 | 0.958 |
| one-language (36) | 0.514 | 0.653 | 0.694 | 0.708 | 0.554 | 0.618 | 0.708 |
| other-language-only (18) | 0.556 | 0.667 | 0.750 | 0.750 | 0.571 | 0.653 | 0.750 |
| hu questions (30) | 0.617 | 0.750 | 0.750 | 0.767 | 0.672 | 0.705 | 0.767 |
| en questions (30) | 0.617 | 0.800 | 0.850 | 0.850 | 0.676 | 0.749 | 0.850 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 30, other language 13, both 5, none 12; in the first five ranked chunks same language 20, other language 13, both 14, none 13.

Retrieval latency of the accuracy run: median 2820 ms, interquartile range 2154 to 5000 ms, p95 7007 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1723 ms, interquartile range 1141 to 3904 ms, p95 5860 ms; reranking median 646 ms, interquartile range 528 to 703 ms, p95 1001 ms.
