# Evidence threshold calibration of semantic-512-records-qwen3_4b-dense

Scale: best cosine similarity of the dense branch. Rule: the lowest threshold at which at most one development negative passes (the gate passes on a score above it): the second-highest negative score.
Threshold: 0.7485103791985693.

- False accepts (refusal questions the gate let through): 1 of 10 (10.0 %, 95 % Wilson interval 1.8 to 40.4 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 5 of 6 (83.3 %, 95 % Wilson interval 43.6 to 97.0 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 11 of 12 (91.7 %). The two questions of a pair ask one need, so no interval is given over the questions.

The rates are read on the development questions the threshold was chosen on, so they are optimistic.

| Negative | Score | Passes |
|---|---|---|
| R11 | 0.7552280577031627 | yes |
| RC3 | 0.7485103791985693 | no |
| RC4 | 0.7199183600779814 | no |
| R20 | 0.6781202257368966 | no |
| RC1 | 0.6609179261168175 | no |
| RC2 | 0.6502267459427965 | no |
| R06 | 0.6422966965433234 | no |
| R05 | 0.6238736888585319 | no |
| R16 | 0.5194586036371676 | no |
| R14 | 0.48088821759356104 | no |
