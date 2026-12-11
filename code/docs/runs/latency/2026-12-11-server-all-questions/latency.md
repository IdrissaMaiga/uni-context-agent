# Latency session of 2026-12-11

Machine: AMD EPYC-Rome Processor, 4 logical CPUs, 8 GB, linux 6.8.0-138-generic, Node.js 24.24.0. Session from 2026-12-11T13:38:15.156Z to 2026-12-11T13:51:39.434Z. 60 queries, the answerable questions only; the refusal and personal-form questions are left out (architecture.md, Section 10.3), 5 repeats each, the arms interleaved; per query the median of its repeats, then over the queries the median, the interquartile range and p95. The first call of each arm is a cold call, reported apart and never in a median.

- semantic-512-records-qwen3_4b-dense-rerank512 (docs/runs/all-questions/wider/semantic-512-records-qwen3_4b-dense-rerank512): semantic-512-records with qwen3_4b, dense, reranking qwen3_reranker_8b_512, k = 10, cross-lingual query off; served by DeepInfra, Fireworks.
- semantic-512-qwen3_4b-dense-rerank512 (docs/runs/all-questions/wider/semantic-512-qwen3_4b-dense-rerank512): semantic-512 with qwen3_4b, dense, reranking qwen3_reranker_8b_512, k = 10, cross-lingual query off; served by DeepInfra, Fireworks.

| Measurement | Queries | Median (ms) | Interquartile range (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| semantic-512-records-qwen3_4b-dense-rerank512 | 60 | 908 | 850 to 985 (134) | 1086 | 709 | 1156 |
| semantic-512-qwen3_4b-dense-rerank512 | 60 | 906 | 822 to 972 (150) | 1099 | 712 | 1511 |

| Arm | Cold call (ms) |
|---|---|
| semantic-512-records-qwen3_4b-dense-rerank512 | 1287 |
| semantic-512-qwen3_4b-dense-rerank512 | 1234 |
