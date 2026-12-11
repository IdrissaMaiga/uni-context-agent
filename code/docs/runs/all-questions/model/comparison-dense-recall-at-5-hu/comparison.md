# Comparison on recall@5, stratum hu

Runs: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense. 30 answerable questions in 30 clusters of one question of the stratum hu.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (7 such resamples over the 2 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@5 | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-dense | 0.650 | -0.033 [-0.221, 0.139] | 6 | 3 / 4 / 23 | 1.000 | no |
| fixed-384-0-bge_m3-dense | 0.600 | -0.083 [-0.284, 0.108] | 1 | 3 / 6 / 21 | 0.508 | no |
| fixed-384-0-qwen3_4b-dense (leader) | 0.683 | | | | | |

Leader: fixed-384-0-qwen3_4b-dense. Selected: fixed-384-0-e5_large-dense.
