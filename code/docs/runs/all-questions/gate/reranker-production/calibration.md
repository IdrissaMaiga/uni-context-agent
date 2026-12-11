# Evidence threshold calibration of semantic-512-records-qwen3_4b-dense-rerank512

Scale: best reranker relevance score. Rule: the lowest threshold at which at most one in ten negatives passes (the gate passes on a score above it): on ten negatives the second-highest score, on twenty the third-highest.
Threshold: 0.984375.

- False accepts (refusal questions the gate let through): 2 of 20 (10.0 %, 95 % Wilson interval 2.8 to 30.1 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 2 of 30 (6.7 %, 95 % Wilson interval 1.8 to 21.3 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 12 of 60 (20.0 %). The two questions of a pair ask one need, so no interval is given over the questions.

| Negative | Score | Passes |
|---|---|---|
| R20 | 0.99609375 | yes |
| R08 | 0.9921875 | yes |
| RC3 | 0.984375 | no |
| RC4 | 0.97265625 | no |
| R15 | 0.97265625 | no |
| R06 | 0.953125 | no |
| RC2 | 0.94140625 | no |
| R09 | 0.9140625 | no |
| R13 | 0.90625 | no |
| R07 | 0.89453125 | no |
| R17 | 0.77734375 | no |
| R16 | 0.73046875 | no |
| RC1 | 0.6796875 | no |
| R11 | 0.6796875 | no |
| R19 | 0.53125 | no |
| R12 | 0.46875 | no |
| R10 | 0.26953125 | no |
| R18 | 0.22265625 | no |
| R14 | 0.04736328125 | no |
| R05 | 0.0244140625 | no |
