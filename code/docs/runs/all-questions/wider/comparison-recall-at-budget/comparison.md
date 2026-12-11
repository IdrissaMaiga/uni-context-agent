# Comparison on recall@budget

Runs: fixed-256-64-qwen3_4b-dense-rerank512, fixed-256-64-qwen3_4b-dense, fixed-256-64-records-qwen3_4b-dense-rerank512, fixed-384-0-qwen3_4b-dense-rerank, fixed-384-0-qwen3_4b-dense, fixed-512-64-qwen3_4b-dense-rerank512, fixed-512-64-qwen3_4b-dense, semantic-512-qwen3_4b-dense-rerank512, semantic-512-qwen3_4b-dense, semantic-512-records-qwen3_4b-dense-rerank512, semantic-512-records-qwen3_4b-dense, structure-512-64-qwen3_4b-dense-rerank, structure-512-64-qwen3_4b-dense, structure-512-64-records-qwen3_4b-dense-rerank512. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (9473 such resamples over the 13 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-256-64-qwen3_4b-dense-rerank512, fixed-256-64-qwen3_4b-dense, fixed-256-64-records-qwen3_4b-dense-rerank512, fixed-384-0-qwen3_4b-dense-rerank, fixed-384-0-qwen3_4b-dense, fixed-512-64-qwen3_4b-dense-rerank512, fixed-512-64-qwen3_4b-dense, semantic-512-qwen3_4b-dense-rerank512, semantic-512-qwen3_4b-dense, semantic-512-records-qwen3_4b-dense-rerank512, semantic-512-records-qwen3_4b-dense, structure-512-64-qwen3_4b-dense-rerank, structure-512-64-qwen3_4b-dense, structure-512-64-records-qwen3_4b-dense-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-256-64-qwen3_4b-dense-rerank512 | 0.883 | -0.017 [-inf, 0.003] | 3622 | 0 / 1 / 29 | 1.000 | no |
| fixed-256-64-qwen3_4b-dense | 0.883 | -0.017 [-inf, 0.003] | 3622 | 0 / 1 / 29 | 1.000 | no |
| fixed-256-64-records-qwen3_4b-dense-rerank512 (leader) | 0.900 | | | | | |
| fixed-384-0-qwen3_4b-dense-rerank | 0.808 | -0.092 [-0.227, -0.017] | 10 | 1 / 5 / 24 | 0.219 | no |
| fixed-384-0-qwen3_4b-dense | 0.775 | -0.125 [-0.286, -0.035] | 4 | 1 / 6 / 23 | 0.125 | no |
| fixed-512-64-qwen3_4b-dense-rerank512 | 0.850 | -0.050 [-0.226, 0.019] | 130 | 1 / 3 / 26 | 0.625 | no |
| fixed-512-64-qwen3_4b-dense | 0.833 | -0.067 [-0.206, 0.010] | 38 | 1 / 4 / 25 | 0.375 | no |
| semantic-512-qwen3_4b-dense-rerank512 | 0.900 | 0.000 [-0.088, 0.060] | 430 | 2 / 1 / 27 | 1.000 | no |
| semantic-512-qwen3_4b-dense | 0.900 | 0.000 [-0.088, 0.060] | 430 | 2 / 1 / 27 | 1.000 | no |
| semantic-512-records-qwen3_4b-dense-rerank512 | 0.900 | 0.000 [-0.088, 0.060] | 430 | 2 / 1 / 27 | 1.000 | no |
| semantic-512-records-qwen3_4b-dense | 0.900 | 0.000 [-0.088, 0.060] | 430 | 2 / 1 / 27 | 1.000 | no |
| structure-512-64-qwen3_4b-dense-rerank | 0.867 | -0.033 [-0.176, 0.048] | 35 | 2 / 3 / 25 | 1.000 | no |
| structure-512-64-qwen3_4b-dense | 0.850 | -0.050 [-0.226, 0.019] | 142 | 1 / 3 / 26 | 0.625 | no |
| structure-512-64-records-qwen3_4b-dense-rerank512 | 0.883 | -0.017 [-0.135, 0.056] | 150 | 2 / 2 / 26 | 1.000 | no |

Leader: fixed-256-64-records-qwen3_4b-dense-rerank512. Selected: fixed-256-64-qwen3_4b-dense-rerank512.
