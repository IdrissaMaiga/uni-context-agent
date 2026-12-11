# Answer check of the question set, 11 December 2026

The 80 questions of `code/docs/questions/question-set-2026-10-28.jsonl` (60 answerable, 20 that the documents cannot answer) put through the production chat path by `pnpm --filter @rag/eval answer-probe --no-judge` (active configuration, no Neptun link). `results.jsonl` holds each answer with the passages of its context in full; `grades.jsonl` the grade of each answer, read against the reference answer of its question and against the passages it cites.

Grades: correct (every asked fact, nothing contradicting the reference), partially_correct, wrong, wrongly_refused, correctly_refused. `supported` is true when every statement of the answer is found in a passage it cites.

| Set | Result |
|---|---|
| Answerable (60) | 48 correct, 1 partially correct, 1 wrong, 10 refused |
| Answered (of 60) | 50, of which 49 fully supported by their cited passages |
| Unanswerable (20) | 20 refused, 4 of them by the generator after the gate |

## Answers that are not fully correct

- SQ1-hu: wrongly_refused. refused at the gate (0.934)
- P06-en: wrongly_refused. refused at the gate (0.980)
- P07-hu: wrong. right two subjects; gives the weekly hours 4 and 5 as credits (6 each), from a table row without its header
- P07-en: wrongly_refused. refused at the gate (0.980)
- P08-hu: wrongly_refused. refused at the gate (0.680)
- P08-en: wrongly_refused. refused at the gate (0.879)
- P10-hu: wrongly_refused. refused at the gate (0.953)
- P14-en: wrongly_refused. refused at the gate (0.984375, equal to the threshold)
- P15-hu: wrongly_refused. refused at the gate (0.969)
- P16-hu: wrongly_refused. refused at the gate (0.957)
- P17-hu: wrongly_refused. refused at the gate (0.961)
- P18-en: partially_correct. says 'on 21 December 2026 and 4 January 2027', as the source line reads, which blurs the range into two days
