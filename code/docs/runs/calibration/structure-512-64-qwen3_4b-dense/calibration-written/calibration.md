# Evidence threshold calibration of structure-512-64-qwen3_4b-dense

Scale: best cosine similarity of the dense branch. Rule: the lowest threshold at which at most one development negative passes (the gate passes on a score above it): the second-highest negative score.
Threshold: 0.7102312662243183.

- False accepts (refusal questions the gate let through): 1 of 10 (10.0 %, 95 % Wilson interval 1.8 to 40.4 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 2 of 6 (33.3 %, 95 % Wilson interval 9.7 to 70.0 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 6 of 12 (50.0 %). The two questions of a pair ask one need, so no interval is given over the questions.

The rates are read on the development questions the threshold was chosen on, so they are optimistic.

| Negative | Score | Passes |
|---|---|---|
| R11 | 0.7530571747108452 | yes |
| RC3 | 0.7102312662243183 | no |
| R20 | 0.6787137656429922 | no |
| R06 | 0.6529645315786262 | no |
| RC1 | 0.6469533146802291 | no |
| RC4 | 0.6406305672641086 | no |
| RC2 | 0.6321384699891806 | no |
| R05 | 0.6238507344070818 | no |
| R16 | 0.5184653416475783 | no |
| R14 | 0.466455657379349 | no |
