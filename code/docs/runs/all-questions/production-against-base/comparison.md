# Comparison on recall@budget

Runs: fixed-384-0-e5_large-dense, semantic-512-records-qwen3_4b-dense-rerank512. 60 answerable questions in 30 pairs.
Paired cluster bootstrap-t interval (studentised) from 10,000 resamples of complete cross-lingual pairs, seed 20261015; resamples with a zero standard error take an infinite t by the sign of their shift (0 such resamples over the 1 intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).
Simplicity order: fixed-384-0-e5_large-dense, semantic-512-records-qwen3_4b-dense-rerank512; runs of one place are separated by the median latency of the dedicated session (no place is shared), then by id.

| Configuration | recall@budget | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |
|---|---|---|---|---|---|---|
| fixed-384-0-e5_large-dense | 0.600 | -0.300 [-0.459, -0.168] | 0 | 0 / 13 / 17 | 0.000 | yes |
| semantic-512-records-qwen3_4b-dense-rerank512 (leader) | 0.900 | | | | | |

Leader: semantic-512-records-qwen3_4b-dense-rerank512. Selected: semantic-512-records-qwen3_4b-dense-rerank512.
