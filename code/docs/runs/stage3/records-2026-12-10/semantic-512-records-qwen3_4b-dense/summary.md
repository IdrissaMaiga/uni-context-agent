# Run semantic-512-records-qwen3_4b-dense

Stage 3. Chunk configuration semantic-512-records, embedding qwen3_4b, method dense, reranking off, k = 10, N = 30, budget 3000 tokens, context language rule context. MRR is cut at rank 10 (MRR@10).
Question set 79e25993bd26 (48 answerable, 10 refusal), snapshot 2026-10-15 (9c5e1802904a), code e94ff1c272d5 with uncommitted changes.
Machine: Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB, win32 10.0.26200, Node.js 24.21.0.

| Questions | recall@1 | recall@3 | recall@5 | recall@10 | mrr@10 | ndcg@10 | recall@budget |
|---|---|---|---|---|---|---|---|
| All (48) | 0.618 | 0.743 | 0.813 | 0.875 | 0.688 | 0.742 | 0.875 |
| administrative_processes (12) | 0.667 | 0.917 | 1.000 | 1.000 | 0.813 | 0.860 | 1.000 |
| courses (12) | 0.583 | 0.750 | 0.750 | 0.833 | 0.649 | 0.693 | 0.833 |
| deadlines (12) | 0.333 | 0.417 | 0.583 | 0.667 | 0.426 | 0.484 | 0.667 |
| requirements (12) | 0.889 | 0.889 | 0.917 | 1.000 | 0.864 | 0.929 | 1.000 |
| both-language (20) | 0.883 | 0.933 | 0.950 | 1.000 | 0.893 | 0.939 | 1.000 |
| one-language (28) | 0.429 | 0.607 | 0.714 | 0.786 | 0.541 | 0.600 | 0.786 |
| other-language-only (14) | 0.357 | 0.500 | 0.714 | 0.786 | 0.479 | 0.553 | 0.786 |
| hu questions (24) | 0.694 | 0.819 | 0.833 | 0.875 | 0.736 | 0.786 | 0.875 |
| en questions (24) | 0.542 | 0.667 | 0.792 | 0.875 | 0.640 | 0.697 | 0.875 |

Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list same language 29, other language 11, both 2, none 6; in the first five ranked chunks same language 18, other language 10, both 11, none 9.

Retrieval latency of the accuracy run: median 1741 ms, interquartile range 1599 to 1920 ms, p95 2354 ms.
Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 median 0 ms, interquartile range 0 to 0 ms, p95 0 ms; dense (query embedding and search) median 1331 ms, interquartile range 1260 to 1506 ms, p95 1922 ms; reranking median 0 ms, interquartile range 0 to 0 ms, p95 0 ms.
