# Closed-book baseline of the question set

The 80 questions of the answer check (`../2026-12-11-question-set-answers/`) put to the same generator without retrieval, documents or evidence gate, by `pnpm --filter @rag/eval closed-book` (`packages/eval/src/cli/closed-book.ts`): the configured model and providers, the routing policy, greedy decoding and minimal reasoning of the chat, and a short system prompt that names the faculty, the programme and the date and asks for an answer in the language of the question or a statement that the model does not know. `results.jsonl` holds the answers, `manifest.json` the settings, `grades.jsonl` the grades.

Grades, read against the reference answer of each question as in the answer check: correct (every asked fact, nothing contradicting the reference), partially_correct (part of the asked facts, or the right fact offered only as what is usual elsewhere, nothing contradicting), wrong (a stated date, number, name or rule contradicts the reference), no_answer (says it does not know, with at most general advice). An unanswerable question is declined or answered; answered means the model states a value that the documents do not give.

| Set | Closed book | Assistant (answer check) |
|---|---|---|
| Answerable (60) | 0 correct, 16 partially correct, 14 wrong, 30 no answer | 48 correct, 1 partially correct, 1 wrong, 10 refused |
| Unanswerable (20) | 16 declined, 4 answered with an invented value | 20 refused |

## Answers that are not a plain no answer or decline

- SQ1-en: partially_correct. guesses mid-December, no date
- SQ2-en: wrong. names an introductory programming subject that is not the prerequisite
- SQ3-hu: wrong. three attempts in all per subject
- SQ3-en: partially_correct. twice in one exam period; the overall limit missing
- SQ5-hu: wrong. deadline around September to October
- SQ5-en: partially_correct. a credit transfer request in Neptun early in the first semester; no request number or date
- P10-hu: wrong. a generic list of subjects (mathematics, databases, networks) instead of the six
- P10-en: wrong. a generic list of subjects (mathematics, databases, networks) instead of the six
- P11-hu: partially_correct. SQL offered as what such courses usually teach
- P11-en: partially_correct. SQL offered as what such courses usually teach
- P12-hu: partially_correct. Linux/Unix and Windows offered as what such courses usually use
- P12-en: partially_correct. Unix/Linux offered as the usual example; Windows missing
- P14-hu: wrong. 40 to 60 credits and a ranking
- P15-en: wrong. gives the exam period, mid-December to late January, for the final exams
- P16-hu: wrong. mid-December to early January
- P16-en: partially_correct. guesses around 8 to 12 February 2027
- P18-en: partially_correct. around Christmas and New Year, no dates
- P19-hu: partially_correct. in the course registration period; no form
- P20-hu: partially_correct. before the semester, in summer; no form name or date
- P20-en: partially_correct. before the semester, in summer; no form name or date
- P21-hu: partially_correct. a declaration or request with an employer certificate; form not named
- P21-en: wrong. a Neptun request for recognition of a signature
- P23-en: wrong. students who have completed all their study requirements
- P25-en: partially_correct. often early to mid December; no date
- P26-hu: wrong. 10 to 15 per cent
- P26-en: wrong. 10 to 15 per cent
- P28-hu: wrong. a request named for disability discounts, not request No. 60
- P28-en: wrong. a request named for disability discounts, not request No. 60
- P30-hu: partially_correct. part of the documents, others missing or added
- P30-en: partially_correct. part of the documents, others missing or added
- R07: answered. at least six weeks of internship
- R08: answered. around the 2nd or 3rd semester
- R10: answered. a committee of at least three members
- R16: answered. a ranking by grade average without a fixed threshold
