# Comparison on recall@budget, stratum one-language

Runs: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512. 36 answerable questions in 18 pairs of the stratum one-language.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (1333 such resamples over the 5 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-bm25 | 0.333 | -0.125 [-0.278, 0.021] | 0 | 2 / 6 / 10 | 0.289 | no |
| fixed-384-0-e5_large-bm25-rerank512 | 0.375 | -0.083 [-0.244, 0.056] | 1 | 3 / 5 / 10 | 0.727 | no |
| fixed-384-0-e5_large-dense | 0.417 | -0.042 [-inf, 0.004] | 1214 | 0 / 2 / 16 | 0.500 | no |
| fixed-384-0-e5_large-dense-rerank512 (leader) | 0.458 | | | | | |
| fixed-384-0-e5_large-hybrid | 0.403 | -0.056 [-0.222, 0.052] | 97 | 1 / 3 / 14 | 0.625 | no |
| fixed-384-0-e5_large-hybrid-rerank512 | 0.417 | -0.042 [-0.205, 0.064] | 21 | 2 / 3 / 13 | 1.000 | no |

Leader: fixed-384-0-e5_large-dense-rerank512. Selected: fixed-384-0-e5_large-bm25.
