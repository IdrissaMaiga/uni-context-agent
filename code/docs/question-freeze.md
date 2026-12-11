# Question-set freeze

Frozen on Wed 28 Oct 2026, before any comparative run (`docs/evaluation-method.md`, section 1). Every figure of the thesis reads all 80 questions.

- Annotation: the drafts of `docs/question-drafts.md` and the pilot questions of `docs/question-set.md` were checked against both frozen dumps in three independent passes the same day (P06 to P17; P18 to P30 with SQ1 to SQ5; R01 to R20). Changes and the decisions taken are listed at the head of `docs/question-drafts.md`; all 20 refusal questions were confirmed unanswered.
- Conversion: `pnpm --filter @rag/eval convert-questions --out docs/questions/unsplit-2026-10-28.jsonl --personal docs/questions/personal-form.jsonl`: 60 answerable, 20 refusal and 10 personal-form questions, 0 problems; file SHA-256 `7af0d3a67482c966df4ede6cf09736443de43c6e8b1ce972cf8491b8d752ddb5`.
- Part labels: `pnpm --filter @rag/eval split --questions docs/questions/unsplit-2026-10-28.jsonl --seed 20261028 --out docs/questions/question-set-2026-10-28.jsonl` wrote a part label into every question (22 and 58 questions), so that each configuration could be run in two parts; `evaluate merge` joins the two runs of a configuration for every figure (`docs/runs/README.md`).
- Frozen file: `docs/questions/question-set-2026-10-28.jsonl`, SHA-256 `79e25993bd26981b24afd5e90fd4ef6cb4bde216e092908b265a95608577e020`, snapshot 2026-10-15 (checksum `9c5e1802904a1be4ff14144ca36436fa7493db3414bb7b3a1891a2b3482bd76c`). Every evaluation run passes this checksum with `--expect-checksum`.

From this date the questions and their marked units do not change. A defect found later is recorded beside its question and reported in chapter 8, not repaired in the file.
