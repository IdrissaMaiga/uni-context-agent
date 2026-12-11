# Comparison on recall@5, stratum en

Runs: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense. 30 answerable questions in 30 clusters of one question of the stratum en.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (19 such resamples over the 2 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@5 | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-dense | 0.467 | -0.300 [-0.491, -0.148] | 0 | 0 / 10 / 20 | 0.002 | yes |
| fixed-384-0-bge_m3-dense | 0.667 | -0.100 [-0.267, 0.024] | 19 | 1 / 5 / 24 | 0.219 | no |
| fixed-384-0-qwen3_4b-dense (leader) | 0.767 | | | | | |

Leader: fixed-384-0-qwen3_4b-dense. Selected: fixed-384-0-bge_m3-dense.
