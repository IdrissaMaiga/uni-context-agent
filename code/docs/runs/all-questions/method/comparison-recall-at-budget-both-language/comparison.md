# Comparison on recall@budget, stratum both-language

Runs: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512. 24 answerable questions in 12 pairs of the stratum both-language.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (8570 such resamples over the 5 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-bm25 | 0.750 | -0.167 [-inf, -0.010] | 312 | 0 / 3 / 9 | 0.250 | no |
| fixed-384-0-e5_large-bm25-rerank512 | 0.792 | -0.125 [-inf, 0.007] | 1164 | 0 / 2 / 10 | 0.500 | no |
| fixed-384-0-e5_large-dense | 0.875 | -0.042 [-inf, 0.012] | 3547 | 0 / 1 / 11 | 1.000 | no |
| fixed-384-0-e5_large-dense-rerank512 | 0.875 | -0.042 [-inf, 0.012] | 3547 | 0 / 1 / 11 | 1.000 | no |
| fixed-384-0-e5_large-hybrid (leader) | 0.917 | | | | | |
| fixed-384-0-e5_large-hybrid-rerank512 | 0.917 | 0.000 [0.000, 0.000] | 0 | 0 / 0 / 12 | 1.000 | no |

Leader: fixed-384-0-e5_large-hybrid. Selected: fixed-384-0-e5_large-bm25.
