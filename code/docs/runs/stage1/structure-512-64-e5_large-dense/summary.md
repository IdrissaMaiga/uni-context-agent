# Run structure-512-64-e5_large-dense

Stage stage1. Chunk configuration structure-512-64, embedding e5_large, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.438 | 0.615 | 0.677 | 0.698 | 0.527 | 0.573 | 0.677 |
| administrative_processes (12) | 0.333 | 0.583 | 0.750 | 0.750 | 0.496 | 0.559 | 0.750 |
| courses (12) | 0.500 | 0.625 | 0.625 | 0.708 | 0.536 | 0.592 | 0.625 |
| deadlines (12) | 0.250 | 0.500 | 0.583 | 0.583 | 0.368 | 0.422 | 0.583 |
| requirements (12) | 0.667 | 0.750 | 0.750 | 0.750 | 0.708 | 0.719 | 0.750 |
| both-language (20) | 0.500 | 0.800 | 0.950 | 0.950 | 0.677 | 0.745 | 0.950 |
| one-language (28) | 0.393 | 0.482 | 0.482 | 0.518 | 0.420 | 0.450 | 0.482 |
| other-language-only (14) | 0.143 | 0.286 | 0.286 | 0.357 | 0.198 | 0.235 | 0.286 |
| hu questions (24) | 0.583 | 0.729 | 0.771 | 0.771 | 0.649 | 0.688 | 0.771 |
| en questions (24) | 0.292 | 0.500 | 0.583 | 0.625 | 0.405 | 0.458 | 0.583 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 28, other language 4, both 0, none 16; in the first five ranked chunks same language 26, other language 4, both 2, none 16.

Retrieval latency of the accuracy run: median 2191 ms, interquartile range 1950 to 2483 ms, p95 2938 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1833 ms, interquartile range 1605 to 2135 ms, p95 2574 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
