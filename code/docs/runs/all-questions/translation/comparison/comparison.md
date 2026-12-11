# Comparison on recall@budget

Runs: fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-xl-en, fixed-384-0-e5_large-dense-xl-both. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (151 such resamples over the 2 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-xl-en, fixed-384-0-e5_large-dense-xl-both; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-dense | 0.600 | -0.092 [-0.194, -0.032] | 10 | 0 / 6 / 24 | 0.031 | yes |
| fixed-384-0-e5_large-dense-xl-en (leader) | 0.692 | | | | | |
| fixed-384-0-e5_large-dense-xl-both | 0.667 | -0.025 [-0.101, 0.029] | 141 | 1 / 3 / 26 | 0.625 | no |

Leader: fixed-384-0-e5_large-dense-xl-en. Selected: fixed-384-0-e5_large-dense-xl-en.
