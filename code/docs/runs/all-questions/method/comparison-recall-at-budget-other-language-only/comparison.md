# Comparison on recall@budget, stratum other-language-only

Runs: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512. 18 answerable questions in 18 clusters of one question of the stratum other-language-only.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (4405 such resamples over the 5 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-bm25 | 0.000 | -0.278 [-0.515, -0.079] | 32 | 0 / 5 / 13 | 0.063 | no |
| fixed-384-0-e5_large-bm25-rerank512 | 0.000 | -0.278 [-0.515, -0.079] | 32 | 0 / 5 / 13 | 0.063 | no |
| fixed-384-0-e5_large-dense | 0.222 | -0.056 [-inf, 0.013] | 3571 | 0 / 1 / 17 | 1.000 | no |
| fixed-384-0-e5_large-dense-rerank512 (leader) | 0.278 | | | | | |
| fixed-384-0-e5_large-hybrid | 0.111 | -0.167 [-inf, -0.035] | 385 | 0 / 3 / 15 | 0.250 | no |
| fixed-384-0-e5_large-hybrid-rerank512 | 0.111 | -0.167 [-inf, -0.035] | 385 | 0 / 3 / 15 | 0.250 | no |

Leader: fixed-384-0-e5_large-dense-rerank512. Selected: fixed-384-0-e5_large-bm25.
