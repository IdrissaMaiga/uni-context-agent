# Test data

The inputs of every test of the thesis. Each file is a copy of a record under `code/docs/`.

| Folder or file | What it is |
|---|---|
| `questions/question-set-2026-10-28.jsonl` | The evaluation question set with its ground truth (the expected passages and answer): 60 answerable questions in 30 Hungarian and English pairs, 20 that the documents cannot answer, and the 10 personal-form questions |
| `questions/personal-form.jsonl` | The ten personal-form questions of the tool-choice check |
| `questions/refusal-probes.jsonl` | The 20 unanswerable questions as put to the whole assistant end to end |
| `questions/README.md` | The format of the question files |
| `../corpus/` | The documents under test: the frozen snapshot, with URLs, retrieval dates and checksums |

The automated tests carry their own inputs beside the code (`__fixtures__/` folders, the Neptun
simulator in `code/packages/neptun/`), and the browser tests are in `code/apps/web/e2e/`.
