# Comparison on mrr@10

Runs: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (6 such resamples over the 5 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-bm25, fixed-384-0-e5_large-bm25-rerank512, fixed-384-0-e5_large-dense, fixed-384-0-e5_large-dense-rerank512, fixed-384-0-e5_large-hybrid, fixed-384-0-e5_large-hybrid-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | mrr@10 | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-bm25 | 0.310 | -0.229 [-0.368, -0.102] | 0 | 4 / 15 / 11 | 0.019 | yes |
| fixed-384-0-e5_large-bm25-rerank512 | 0.439 | -0.100 [-0.212, -0.005] | 0 | 3 / 8 / 19 | 0.227 | no |
| fixed-384-0-e5_large-dense | 0.421 | -0.119 [-0.206, -0.055] | 0 | 1 / 10 / 19 | 0.012 | yes |
| fixed-384-0-e5_large-dense-rerank512 (leader) | 0.539 | | | | | |
| fixed-384-0-e5_large-hybrid | 0.432 | -0.108 [-0.204, -0.016] | 0 | 4 / 10 / 16 | 0.180 | no |
| fixed-384-0-e5_large-hybrid-rerank512 | 0.523 | -0.017 [-0.112, 0.050] | 6 | 4 / 3 / 23 | 1.000 | no |

Leader: fixed-384-0-e5_large-dense-rerank512. Selected: fixed-384-0-e5_large-bm25-rerank512.
