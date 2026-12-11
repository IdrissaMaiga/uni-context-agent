# Comparison on mrr@10

Runs: fixed-256-64-qwen3_4b-dense-rerank512, fixed-256-64-qwen3_4b-dense, fixed-256-64-records-qwen3_4b-dense-rerank512, fixed-384-0-qwen3_4b-dense-rerank, fixed-384-0-qwen3_4b-dense, fixed-512-64-qwen3_4b-dense-rerank512, fixed-512-64-qwen3_4b-dense, semantic-512-qwen3_4b-dense-rerank512, semantic-512-qwen3_4b-dense, semantic-512-records-qwen3_4b-dense-rerank512, semantic-512-records-qwen3_4b-dense, structure-512-64-qwen3_4b-dense-rerank, structure-512-64-qwen3_4b-dense, structure-512-64-records-qwen3_4b-dense-rerank512. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (451 such resamples over the 13 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-256-64-qwen3_4b-dense-rerank512, fixed-256-64-qwen3_4b-dense, fixed-256-64-records-qwen3_4b-dense-rerank512, fixed-384-0-qwen3_4b-dense-rerank, fixed-384-0-qwen3_4b-dense, fixed-512-64-qwen3_4b-dense-rerank512, fixed-512-64-qwen3_4b-dense, semantic-512-qwen3_4b-dense-rerank512, semantic-512-qwen3_4b-dense, semantic-512-records-qwen3_4b-dense-rerank512, semantic-512-records-qwen3_4b-dense, structure-512-64-qwen3_4b-dense-rerank, structure-512-64-qwen3_4b-dense, structure-512-64-records-qwen3_4b-dense-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | mrr@10 | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-256-64-qwen3_4b-dense-rerank512 | 0.723 | -0.130 [-0.259, -0.025] | 0 | 1 / 10 / 19 | 0.012 | yes |
| fixed-256-64-qwen3_4b-dense | 0.570 | -0.283 [-0.436, -0.143] | 0 | 2 / 16 / 12 | 0.001 | yes |
| fixed-256-64-records-qwen3_4b-dense-rerank512 | 0.763 | -0.090 [-0.203, 0.007] | 0 | 2 / 8 / 20 | 0.109 | no |
| fixed-384-0-qwen3_4b-dense-rerank | 0.674 | -0.179 [-0.325, -0.083] | 0 | 1 / 10 / 19 | 0.012 | yes |
| fixed-384-0-qwen3_4b-dense | 0.586 | -0.267 [-0.418, -0.146] | 0 | 1 / 15 / 14 | 0.001 | yes |
| fixed-512-64-qwen3_4b-dense-rerank512 | 0.773 | -0.079 [-0.194, 0.008] | 0 | 3 / 7 / 20 | 0.344 | no |
| fixed-512-64-qwen3_4b-dense | 0.694 | -0.159 [-0.305, -0.041] | 0 | 3 / 11 / 16 | 0.057 | no |
| semantic-512-qwen3_4b-dense-rerank512 | 0.819 | -0.033 [-inf, -0.003] | 431 | 0 / 3 / 27 | 0.250 | no |
| semantic-512-qwen3_4b-dense | 0.673 | -0.180 [-0.284, -0.094] | 0 | 1 / 15 / 14 | 0.001 | yes |
| semantic-512-records-qwen3_4b-dense-rerank512 (leader) | 0.853 | | | | | |
| semantic-512-records-qwen3_4b-dense | 0.682 | -0.170 [-0.279, -0.086] | 0 | 1 / 14 / 15 | 0.001 | yes |
| structure-512-64-qwen3_4b-dense-rerank | 0.800 | -0.052 [-0.199, 0.037] | 3 | 3 / 4 / 23 | 1.000 | no |
| structure-512-64-qwen3_4b-dense | 0.696 | -0.157 [-0.302, -0.054] | 0 | 3 / 9 / 18 | 0.146 | no |
| structure-512-64-records-qwen3_4b-dense-rerank512 | 0.832 | -0.021 [-0.142, 0.052] | 17 | 3 / 3 / 24 | 1.000 | no |

Leader: semantic-512-records-qwen3_4b-dense-rerank512. Selected: fixed-256-64-records-qwen3_4b-dense-rerank512.
