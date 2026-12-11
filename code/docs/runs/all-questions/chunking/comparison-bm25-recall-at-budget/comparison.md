# Comparison on recall@budget

Runs: fixed-256-64-e5_large-bm25, fixed-384-0-e5_large-bm25, fixed-512-64-e5_large-bm25, semantic-512-e5_large-bm25, structure-512-64-e5_large-bm25. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (509 such resamples over the 4 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-bm25, fixed-512-64-e5_large-bm25, fixed-256-64-e5_large-bm25, structure-512-64-e5_large-bm25, semantic-512-e5_large-bm25; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-256-64-e5_large-bm25 | 0.500 | -0.042 [-0.133, 0.031] | 17 | 2 / 4 / 24 | 0.688 | no |
| fixed-384-0-e5_large-bm25 | 0.500 | -0.042 [-0.112, 0.019] | 10 | 1 / 5 / 24 | 0.219 | no |
| fixed-512-64-e5_large-bm25 (leader) | 0.542 | | | | | |
| semantic-512-e5_large-bm25 | 0.517 | -0.025 [-0.120, 0.034] | 36 | 2 / 3 / 25 | 1.000 | no |
| structure-512-64-e5_large-bm25 | 0.533 | -0.008 [-inf, 0.036] | 446 | 1 / 2 / 27 | 1.000 | no |

Leader: fixed-512-64-e5_large-bm25. Selected: fixed-384-0-e5_large-bm25.
