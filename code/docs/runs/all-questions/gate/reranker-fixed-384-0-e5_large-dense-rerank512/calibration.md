# Evidence threshold calibration of fixed-384-0-e5_large-dense-rerank512

Scale: best reranker relevance score. Rule: the lowest threshold at which at most one in ten negatives passes (the gate passes on a score above it): on ten negatives the second-highest score, on twenty the third-highest.
Threshold: 0.98046875.

- False accepts (refusal questions the gate let through): 2 of 20 (10.0 %, 95 % Wilson interval 2.8 to 30.1 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 6 of 30 (20.0 %, 95 % Wilson interval 9.5 to 37.3 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 24 of 60 (40.0 %). The two questions of a pair ask one need, so no interval is given over the questions.

| Negative | Score | Passes |
|---|---|---|
| R20 | 0.99609375 | yes |
| R08 | 0.9921875 | yes |
| RC3 | 0.98046875 | no |
| R07 | 0.9609375 | no |
| R06 | 0.953125 | no |
| RC2 | 0.9453125 | no |
| R13 | 0.9453125 | no |
| R15 | 0.93359375 | no |
| R05 | 0.87890625 | no |
| R09 | 0.8515625 | no |
| R11 | 0.796875 | no |
| R17 | 0.75390625 | no |
| RC4 | 0.59375 | no |
| R18 | 0.59375 | no |
| R19 | 0.59375 | no |
| RC1 | 0.5 | no |
| R10 | 0.5 | no |
| R16 | 0.5 | no |
| R12 | 0.46875 | no |
| R14 | 0.46875 | no |
