# Run fixed-384-0-e5_large-dense-rerank

Stage calibration. Chunk configuration fixed-384-0, embedding e5_large, method dense, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 5ec1fd2af58e.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.333 | 0.417 | 0.542 | 0.583 | 0.392 | 0.450 | 0.583 |
| administrative_processes (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| courses (4) | 0.000 | 0.000 | 0.125 | 0.250 | 0.000 | 0.096 | 0.250 |
| deadlines (4) | 0.250 | 0.250 | 0.500 | 0.500 | 0.300 | 0.347 | 0.500 |
| requirements (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.875 | 0.908 | 1.000 |
| one-language (8) | 0.125 | 0.125 | 0.313 | 0.375 | 0.150 | 0.221 | 0.375 |
| other-language-only (4) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hu questions (6) | 0.333 | 0.500 | 0.750 | 0.833 | 0.450 | 0.567 | 0.833 |
| en questions (6) | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 | 0.333 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 6, other language 0, both 0, none 6; in the first five ranked chunks same language 6, other language 0, both 0, none 6.

Retrieval latency of the accuracy run: median 2734 ms, interquartile range 2471 to 2999 ms, p95 3640 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1618 ms, interquartile range 1476 to 1896 ms, p95 2114 ms; reranking median 652 ms, interquartile range 513 to 728 ms, p95 1477 ms.
