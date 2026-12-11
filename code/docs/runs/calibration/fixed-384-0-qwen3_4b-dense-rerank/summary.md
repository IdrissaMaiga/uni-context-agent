# Run fixed-384-0-qwen3_4b-dense-rerank

Stage calibration. Chunk configuration fixed-384-0, embedding qwen3_4b, method dense, reranking qwen3_reranker_8b, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (12 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code 696bc3eab251.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (12) | 0.500 | 0.625 | 0.708 | 0.792 | 0.570 | 0.633 | 0.792 |
| administrative_processes (2) | 0.500 | 1.000 | 1.000 | 1.000 | 0.750 | 0.815 | 1.000 |
| courses (4) | 0.500 | 0.625 | 0.875 | 0.875 | 0.550 | 0.659 | 0.875 |
| deadlines (4) | 0.250 | 0.250 | 0.250 | 0.500 | 0.286 | 0.333 | 0.500 |
| requirements (2) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| both-language (4) | 0.750 | 1.000 | 1.000 | 1.000 | 0.875 | 0.908 | 1.000 |
| one-language (8) | 0.375 | 0.438 | 0.563 | 0.688 | 0.418 | 0.496 | 0.688 |
| other-language-only (4) | 0.500 | 0.625 | 0.625 | 0.875 | 0.536 | 0.646 | 0.875 |
| hu questions (6) | 0.333 | 0.500 | 0.667 | 0.667 | 0.450 | 0.503 | 0.667 |
| en questions (6) | 0.667 | 0.750 | 0.750 | 0.917 | 0.690 | 0.764 | 0.917 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 5, other language 3, both 1, none 3; in the first five ranked chunks same language 4, other language 2, both 2, none 4.

Retrieval latency of the accuracy run: median 4073 ms, interquartile range 3319 to 4822 ms, p95 7251 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 3022 ms, interquartile range 2426 to 3625 ms, p95 6254 ms; reranking median 586 ms, interquartile range 542 to 615 ms, p95 1511 ms.
