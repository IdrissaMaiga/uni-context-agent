# Evidence threshold calibration of semantic-512-records-qwen3_4b-dense-rerank512

Scale: best reranker relevance score. Rule: the lowest threshold at which at most one development negative passes (the gate passes on a score above it): the second-highest negative score.
Threshold: 0.984375.

- False accepts (refusal questions the gate let through): 1 of 10 (10.0 %, 95 % Wilson interval 1.8 to 40.4 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 0 of 6 (0.0 %, 95 % Wilson interval 0.0 to 39.0 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 2 of 12 (16.7 %). The two questions of a pair ask one need, so no interval is given over the questions.

The rates are read on the development questions the threshold was chosen on, so they are optimistic.

| Negative | Score | Passes |
|---|---|---|
| R20 | 0.99609375 | yes |
| RC3 | 0.984375 | no |
| RC4 | 0.97265625 | no |
| R06 | 0.953125 | no |
| RC2 | 0.94140625 | no |
| R16 | 0.73046875 | no |
| RC1 | 0.6796875 | no |
| R11 | 0.6796875 | no |
| R14 | 0.04736328125 | no |
| R05 | 0.0244140625 | no |
