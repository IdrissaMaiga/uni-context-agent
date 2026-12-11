# Evidence threshold calibration of fixed-384-0-e5_large-dense-rerank

Scale: best reranker relevance score. Rule: the lowest threshold at which at most one development negative passes (the gate passes on a score above it): the second-highest negative score.
Threshold: 0.98046875.

- False accepts (refusal questions the gate let through): 1 of 10 (10.0 %, 95 % Wilson interval 1.8 to 40.4 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 3 of 6 (50.0 %, 95 % Wilson interval 18.8 to 81.2 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 8 of 12 (66.7 %). The two questions of a pair ask one need, so no interval is given over the questions.

The rates are read on the development questions the threshold was chosen on, so they are optimistic.

| Negative | Score | Passes |
|---|---|---|
| RC3 | 0.99609375 | yes |
| R20 | 0.98046875 | no |
| R06 | 0.89453125 | no |
| RC2 | 0.87890625 | no |
| R05 | 0.87890625 | no |
| R11 | 0.796875 | no |
| RC1 | 0.65234375 | no |
| RC4 | 0.65234375 | no |
| R14 | 0.46875 | no |
| R16 | 0.3203125 | no |
