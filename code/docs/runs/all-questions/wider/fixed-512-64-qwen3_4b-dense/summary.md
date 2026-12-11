# Run fixed-512-64-qwen3_4b-dense

Stage all-questions. Chunk configuration fixed-512-64, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code 422d33816f1b with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.617 | 0.783 | 0.850 | 0.850 | 0.694 | 0.743 | 0.833 |
| administrative_processes (14) | 0.643 | 0.857 | 0.929 | 0.929 | 0.752 | 0.796 | 0.857 |
| courses (16) | 0.625 | 0.688 | 0.875 | 0.875 | 0.643 | 0.736 | 0.875 |
| deadlines (16) | 0.500 | 0.625 | 0.625 | 0.625 | 0.563 | 0.579 | 0.625 |
| requirements (14) | 0.714 | 1.000 | 1.000 | 1.000 | 0.845 | 0.885 | 1.000 |
| both-language (24) | 0.625 | 0.917 | 0.958 | 0.958 | 0.772 | 0.820 | 0.917 |
| one-language (36) | 0.611 | 0.694 | 0.778 | 0.778 | 0.642 | 0.692 | 0.778 |
| other-language-only (18) | 0.639 | 0.694 | 0.778 | 0.778 | 0.667 | 0.710 | 0.778 |
| hu questions (30) | 0.617 | 0.750 | 0.833 | 0.833 | 0.677 | 0.726 | 0.833 |
| en questions (30) | 0.617 | 0.817 | 0.867 | 0.867 | 0.711 | 0.760 | 0.833 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 34, other language 14, both 2, none 10; in the first five ranked chunks same language 27, other language 15, both 9, none 9.

Retrieval latency of the accuracy run: median 2093 ms, interquartile range 1828 to 4158 ms, p95 6489 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1570 ms, interquartile range 1345 to 3583 ms, p95 5931 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
