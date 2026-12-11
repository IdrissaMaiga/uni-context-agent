# Evidence threshold calibration of structure-512-64-qwen3_4b-dense-rerank

Scale: best reranker relevance score. Rule: the lowest threshold at which at most one development negative passes (the gate passes on a score above it): the second-highest negative score.
Threshold: 0.9921875.

- False accepts (refusal questions the gate let through): 0 of 10 (0.0 %, 95 % Wilson interval 0.0 to 27.8 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 2 of 6 (33.3 %, 95 % Wilson interval 9.7 to 70.0 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 4 of 12 (33.3 %). The two questions of a pair ask one need, so no interval is given over the questions.

The rates are read on the development questions the threshold was chosen on, so they are optimistic.

| Negative | Score | Passes |
|---|---|---|
| RC2 | 0.9921875 | no |
| RC4 | 0.9921875 | no |
| R20 | 0.9921875 | no |
| RC3 | 0.984375 | no |
| RC1 | 0.90625 | no |
| R06 | 0.8671875 | no |
| R05 | 0.8359375 | no |
| R11 | 0.73046875 | no |
| R16 | 0.73046875 | no |
| R14 | 0.22265625 | no |
