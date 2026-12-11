# Comparison on recall@5

Runs: fixed-256-64-qwen3_4b-dense-rerank512, fixed-256-64-qwen3_4b-dense, fixed-256-64-records-qwen3_4b-dense-rerank512, fixed-384-0-qwen3_4b-dense-rerank, fixed-384-0-qwen3_4b-dense, fixed-512-64-qwen3_4b-dense-rerank512, fixed-512-64-qwen3_4b-dense, semantic-512-qwen3_4b-dense-rerank512, semantic-512-qwen3_4b-dense, semantic-512-records-qwen3_4b-dense-rerank512, semantic-512-records-qwen3_4b-dense, structure-512-64-qwen3_4b-dense-rerank, structure-512-64-qwen3_4b-dense, structure-512-64-records-qwen3_4b-dense-rerank512. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (6757 such resamples over the 13 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-256-64-qwen3_4b-dense-rerank512, fixed-256-64-qwen3_4b-dense, fixed-256-64-records-qwen3_4b-dense-rerank512, fixed-384-0-qwen3_4b-dense-rerank, fixed-384-0-qwen3_4b-dense, fixed-512-64-qwen3_4b-dense-rerank512, fixed-512-64-qwen3_4b-dense, semantic-512-qwen3_4b-dense-rerank512, semantic-512-qwen3_4b-dense, semantic-512-records-qwen3_4b-dense-rerank512, semantic-512-records-qwen3_4b-dense, structure-512-64-qwen3_4b-dense-rerank, structure-512-64-qwen3_4b-dense, structure-512-64-records-qwen3_4b-dense-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@5 | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-256-64-qwen3_4b-dense-rerank512 | 0.850 | -0.050 [-0.144, 0.051] | 7 | 1 / 5 / 24 | 0.219 | no |
| fixed-256-64-qwen3_4b-dense | 0.792 | -0.108 [-0.276, -0.016] | 4 | 1 / 6 / 23 | 0.125 | no |
| fixed-256-64-records-qwen3_4b-dense-rerank512 | 0.883 | -0.017 [-0.097, 0.084] | 122 | 1 / 3 / 26 | 0.625 | no |
| fixed-384-0-qwen3_4b-dense-rerank | 0.800 | -0.100 [-0.201, -0.039] | 5 | 0 / 7 / 23 | 0.016 | yes |
| fixed-384-0-qwen3_4b-dense | 0.725 | -0.175 [-0.331, -0.079] | 1 | 0 / 9 / 21 | 0.004 | yes |
| fixed-512-64-qwen3_4b-dense-rerank512 | 0.850 | -0.050 [-inf, -0.003] | 418 | 0 / 3 / 27 | 0.250 | no |
| fixed-512-64-qwen3_4b-dense | 0.850 | -0.050 [-inf, -0.003] | 418 | 0 / 3 / 27 | 0.250 | no |
| semantic-512-qwen3_4b-dense-rerank512 (leader) | 0.900 | | | | | |
| semantic-512-qwen3_4b-dense | 0.850 | -0.050 [-inf, -0.013] | 416 | 0 / 3 / 27 | 0.250 | no |
| semantic-512-records-qwen3_4b-dense-rerank512 | 0.900 | 0.000 [0.000, 0.000] | 0 | 0 / 0 / 30 | 1.000 | no |
| semantic-512-records-qwen3_4b-dense | 0.850 | -0.050 [-inf, -0.013] | 416 | 0 / 3 / 27 | 0.250 | no |
| structure-512-64-qwen3_4b-dense-rerank | 0.867 | -0.033 [-inf, 0.000] | 1221 | 0 / 2 / 28 | 0.500 | no |
| structure-512-64-qwen3_4b-dense | 0.833 | -0.067 [-0.161, -0.015] | 125 | 0 / 4 / 26 | 0.125 | no |
| structure-512-64-records-qwen3_4b-dense-rerank512 | 0.883 | -0.017 [-inf, 0.003] | 3604 | 0 / 1 / 29 | 1.000 | no |

Leader: semantic-512-qwen3_4b-dense-rerank512. Selected: fixed-256-64-qwen3_4b-dense-rerank512.
