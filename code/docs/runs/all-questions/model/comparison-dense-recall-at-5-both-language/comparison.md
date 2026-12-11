# Comparison on recall@5, stratum both-language

Runs: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense. 24 answerable questions in 12 pairs of the stratum both-language.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (1458 such resamples over the 2 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-dense, fixed-384-0-bge_m3-dense, fixed-384-0-qwen3_4b-dense; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@5 | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-dense | 0.875 | -0.042 [-inf, 0.112] | 1140 | 1 / 1 / 10 | 1.000 | no |
| fixed-384-0-bge_m3-dense (leader) | 0.917 | | | | | |
| fixed-384-0-qwen3_4b-dense | 0.875 | -0.042 [-inf, 0.089] | 318 | 1 / 2 / 9 | 1.000 | no |

Leader: fixed-384-0-bge_m3-dense. Selected: fixed-384-0-e5_large-dense.
