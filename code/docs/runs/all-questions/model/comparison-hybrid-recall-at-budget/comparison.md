# Comparison on recall@budget

Runs: fixed-384-0-e5_large-hybrid, fixed-384-0-bge_m3-hybrid, fixed-384-0-qwen3_4b-hybrid. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (1 such resamples over the 2 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-hybrid, fixed-384-0-bge_m3-hybrid, fixed-384-0-qwen3_4b-hybrid; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-hybrid | 0.608 | -0.125 [-0.235, -0.036] | 1 | 1 / 8 / 21 | 0.039 | yes |
| fixed-384-0-bge_m3-hybrid | 0.650 | -0.083 [-0.192, 0.012] | 0 | 2 / 7 / 21 | 0.180 | no |
| fixed-384-0-qwen3_4b-hybrid (leader) | 0.733 | | | | | |

Leader: fixed-384-0-qwen3_4b-hybrid. Selected: fixed-384-0-bge_m3-hybrid.
