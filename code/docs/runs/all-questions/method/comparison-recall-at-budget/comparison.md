# Comparison on recall@budget

Runs: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (1325 such resamples over the 5 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-bm25 | 0.500 | -0.125 [-0.256, -0.010] | 0 | 3 / 9 / 18 | 0.146 | no |
| fixed-384-0-e5_large-bm25-rerank512 | 0.542 | -0.083 [-0.221, 0.022] | 0 | 4 / 7 / 19 | 0.549 | no |
| fixed-384-0-e5_large-dense | 0.600 | -0.025 [-inf, 0.001] | 1268 | 0 / 2 / 28 | 0.500 | no |
| fixed-384-0-e5_large-dense-rerank512 (leader) | 0.625 | | | | | |
| fixed-384-0-e5_large-hybrid | 0.608 | -0.017 [-0.098, 0.056] | 44 | 2 / 3 / 25 | 1.000 | no |
| fixed-384-0-e5_large-hybrid-rerank512 | 0.617 | -0.008 [-0.093, 0.063] | 13 | 3 / 3 / 24 | 1.000 | no |

Leader: fixed-384-0-e5_large-dense-rerank512. Selected: fixed-384-0-e5_large-bm25.
