# Comparison on recall@5

Runs: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (1 such resamples over the 2 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@5 | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-dense | 0.558 | -0.167 [-0.320, -0.034] | 0 | 3 / 11 / 16 | 0.057 | no |
| fixed-384-0-bge_m3-dense | 0.633 | -0.092 [-0.251, 0.054] | 1 | 3 / 7 / 20 | 0.344 | no |
| fixed-384-0-qwen3_4b-dense (leader) | 0.725 | | | | | |

Leader: fixed-384-0-qwen3_4b-dense. Selected: fixed-384-0-e5_large-dense.
