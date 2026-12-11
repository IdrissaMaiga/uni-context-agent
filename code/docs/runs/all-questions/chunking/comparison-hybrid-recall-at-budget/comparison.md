# Comparison on recall@budget

Runs: fixed-256-64-e5_large-hybrid, fixed-384-0-e5_large-hybrid, fixed-512-64-e5_large-hybrid, semantic-512-e5_large-hybrid, structure-512-64-e5_large-hybrid. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (8 such resamples over the 4 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-hybrid, fixed-512-64-e5_large-hybrid, fixed-256-64-e5_large-hybrid, structure-512-64-e5_large-hybrid, semantic-512-e5_large-hybrid; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-256-64-e5_large-hybrid | 0.667 | -0.033 [-0.126, 0.080] | 1 | 2 / 5 / 23 | 0.453 | no |
| fixed-384-0-e5_large-hybrid | 0.608 | -0.092 [-0.181, -0.016] | 1 | 1 / 8 / 21 | 0.039 | yes |
| fixed-512-64-e5_large-hybrid | 0.675 | -0.025 [-0.115, 0.092] | 3 | 2 / 5 / 23 | 0.453 | no |
| semantic-512-e5_large-hybrid (leader) | 0.700 | | | | | |
| structure-512-64-e5_large-hybrid | 0.650 | -0.050 [-0.140, 0.031] | 3 | 2 / 6 / 22 | 0.289 | no |

Leader: semantic-512-e5_large-hybrid. Selected: fixed-512-64-e5_large-hybrid.
