# Comparison on recall@budget

Runs: fixed-256-64-e5_large-dense, fixed-384-0-e5_large-dense, fixed-512-64-e5_large-dense, semantic-512-e5_large-dense, structure-512-64-e5_large-dense. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (6 such resamples over the 4 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-dense, fixed-512-64-e5_large-dense, fixed-256-64-e5_large-dense, structure-512-64-e5_large-dense, semantic-512-e5_large-dense; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-256-64-e5_large-dense | 0.700 | -0.058 [-0.187, 0.068] | 0 | 3 / 6 / 21 | 0.508 | no |
| fixed-384-0-e5_large-dense | 0.600 | -0.158 [-0.325, -0.067] | 1 | 0 / 8 / 22 | 0.008 | yes |
| fixed-512-64-e5_large-dense | 0.700 | -0.058 [-0.152, 0.050] | 1 | 1 / 6 / 23 | 0.125 | no |
| semantic-512-e5_large-dense (leader) | 0.758 | | | | | |
| structure-512-64-e5_large-dense | 0.683 | -0.075 [-0.196, 0.036] | 4 | 1 / 6 / 23 | 0.125 | no |

Leader: semantic-512-e5_large-dense. Selected: fixed-512-64-e5_large-dense.
