# Comparison on recall@budget, stratum hu

Runs: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512. 30 answerable questions in 30 clusters of one question of the stratum hu.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (4358 such resamples over the 5 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-bm25 | 0.667 | -0.133 [-0.307, 0.005] | 8 | 1 / 6 / 23 | 0.125 | no |
| fixed-384-0-e5_large-bm25-rerank512 | 0.750 | -0.050 [-0.202, 0.059] | 156 | 1 / 3 / 26 | 0.625 | no |
| fixed-384-0-e5_large-dense | 0.700 | -0.100 [-0.351, -0.018] | 123 | 0 / 4 / 26 | 0.125 | no |
| fixed-384-0-e5_large-dense-rerank512 | 0.717 | -0.083 [-inf, -0.009] | 445 | 0 / 3 / 27 | 0.250 | no |
| fixed-384-0-e5_large-hybrid | 0.783 | -0.017 [-inf, 0.003] | 3626 | 0 / 1 / 29 | 1.000 | no |
| fixed-384-0-e5_large-hybrid-rerank512 (leader) | 0.800 | | | | | |

Leader: fixed-384-0-e5_large-hybrid-rerank512. Selected: fixed-384-0-e5_large-bm25.
