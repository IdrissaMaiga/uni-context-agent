# Run fixed-384-0-qwen3_4b-dense

Stage all-questions. Chunk configuration fixed-384-0, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (60 answerable, 20 refusal), snapshot 2026-10-15 (9c5e1802904a), code cd523f53c50d with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (60) | 0.508 | 0.683 | 0.725 | 0.808 | 0.586 | 0.648 | 0.775 |
| administrative_processes (14) | 0.571 | 0.786 | 0.786 | 0.857 | 0.676 | 0.720 | 0.857 |
| courses (16) | 0.438 | 0.563 | 0.656 | 0.781 | 0.493 | 0.580 | 0.719 |
| deadlines (16) | 0.188 | 0.500 | 0.500 | 0.625 | 0.328 | 0.400 | 0.563 |
| requirements (14) | 0.893 | 0.929 | 1.000 | 1.000 | 0.895 | 0.938 | 1.000 |
| both-language (24) | 0.729 | 0.875 | 0.875 | 0.958 | 0.788 | 0.839 | 0.875 |
| one-language (36) | 0.361 | 0.556 | 0.625 | 0.708 | 0.451 | 0.521 | 0.708 |
| other-language-only (18) | 0.333 | 0.556 | 0.611 | 0.750 | 0.433 | 0.519 | 0.750 |
| hu questions (30) | 0.500 | 0.633 | 0.683 | 0.767 | 0.572 | 0.622 | 0.700 |
| en questions (30) | 0.517 | 0.733 | 0.767 | 0.850 | 0.599 | 0.674 | 0.850 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 32, other language 13, both 1, none 14; in the first five ranked chunks same language 25, other language 10, both 7, none 18.

Retrieval latency of the accuracy run: median 1633 ms, interquartile range 1521 to 1986 ms, p95 7087 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1304 ms, interquartile range 1195 to 1651 ms, p95 6729 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
