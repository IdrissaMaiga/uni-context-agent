# Evidence threshold calibration of structure-512-64-e5_large-hybrid-k10

Scale: best cosine similarity of the dense branch. Rule: the lowest threshold at which at most one development negative passes (the gate passes on a score above it): the second-highest negative score.
Threshold: 0.8725377321243286.

- False accepts (refusal questions the gate let through): 1 of 10 (10.0 %, 95 % Wilson interval 1.8 to 40.4 %).
- False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 5 of 6 (83.3 %, 95 % Wilson interval 43.6 to 97.0 %). The pairs are the independent information needs, so this is the false-refusal rate with its interval.
- False refusals of answerable questions, descriptive: 11 of 12 (91.7 %). The two questions of a pair ask one need, so no interval is given over the questions.

The rates are read on the development questions the threshold was chosen on, so they are optimistic.

| Negative | Score | Passes |
|---|---|---|
| R11 | 0.8736265822426443 | yes |
| RC3 | 0.8725377321243286 | no |
| R16 | 0.8526577695412143 | no |
| RC1 | 0.8517071185461202 | no |
| R20 | 0.8465792536735595 | no |
| R06 | 0.8428491762696715 | no |
| RC2 | 0.8276635059017992 | no |
| R05 | 0.8145719170570374 | no |
| RC4 | 0.8100460284920928 | no |
| R14 | 0.793894397848512 | no |
