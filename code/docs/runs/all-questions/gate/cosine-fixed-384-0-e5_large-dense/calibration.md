# Evidence threshold calibration of fixed-384-0-e5_large-dense

Scale: best cosine similarity of the dense branch. Rule: the lowest threshold at which at most one in ten negatives passes (the gate passes on a score above it): on ten negatives the second-highest score, on twenty the third-highest.
Threshold: 0.8695082327576948.

- False accepts (refusal questions the gate let through): 2 of 20 (10.0 %, 95 % Wilson interval 2.8 to 30.1 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 21 of 30 (70.0 %, 95 % Wilson interval 52.1 to 83.3 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 51 of 60 (85.0 %). The two questions of a pair ask one need, so no interval is given over the questions.

| Negative | Score | Passes |
|---|---|---|
| R07 | 0.8757133744869646 | yes |
| RC3 | 0.8712651210269275 | yes |
| R08 | 0.8695082327576948 | no |
| R12 | 0.8600552338378205 | no |
| RC1 | 0.851320292094955 | no |
| R17 | 0.8473323401608888 | no |
| R06 | 0.8459706902503967 | no |
| R16 | 0.8439409732818604 | no |
| R11 | 0.8438573386584142 | no |
| R15 | 0.8398402488088864 | no |
| R20 | 0.8393888723668124 | no |
| R19 | 0.8369531035423279 | no |
| R09 | 0.8353550434112608 | no |
| RC2 | 0.8249665498733579 | no |
| R10 | 0.8236846923828125 | no |
| R05 | 0.8200721633477323 | no |
| RC4 | 0.8166098107928165 | no |
| R13 | 0.8154935130771123 | no |
| R18 | 0.8135833386654661 | no |
| R14 | 0.7812261553445721 | no |
