# Source archive of the thesis

Idrissa Maiga: Design and Implementation of a RAG-Based Intelligent University
Assistant System. BSc thesis, Obuda University, John von Neumann Faculty of
Informatics, 2026.

The archive is taken from the final commits of the project and of the thesis
(code 18468fd, thesis 1f2aa94).

## Test data and run records

`test-data/` holds the inputs of the tests (question set with ground truth and
refusal probes). The results are reported in the thesis; the run records under
`code/docs/runs/` hold the measurements behind them.

## Where the thesis points

| The thesis refers to | Path in this archive |
|---|---|
| The commands of an update and of the backup (Section 6.7) | `code/deploy/README.md`, with `update-web.sh`, `backup.sh` and `restore-check.sh` |
| The evaluation question set with its ground truth (Section 8.3.1, Appendix A) | `code/docs/questions/` (`question-set-2026-10-28.jsonl`, `README.md`), with the freeze record `code/docs/question-freeze.md` and the guideline `code/docs/question-set.md` |
| The evaluation method: the search over configurations, its decision rule and the production choice (Sections 8.3 and 9.2) | `code/docs/evaluation-method.md` |
| The runs of the comparisons, the wider runs of the production choice, the calibration of the gate and the refusal checks (Sections 8.3 and 9.2) | `code/docs/runs/`, with `README.md` mapping each folder to the comparison and table of the thesis and `one-factor-comparisons.md` summarising the comparisons of one factor at a time; each run folder holds `manifest.json` with the machine, models and providers, `summary.md` and the per-question results. The end-to-end refusal probe of the production configuration is in `code/docs/probes/2026-12-10-refusal-semantic-records-0984/`, and the records view of the curriculum tables in `code/packages/ingestion/src/pipeline/records.ts` and `parsers/curriculum.ts` |
| The retrieval time of NFR1 on the server (Sections 6.7 and 9.2) | `code/docs/runs/latency/2026-12-11-server-all-questions/` (`latency.md` and the measurements, all 60 answerable questions) |
| The test map (Sections 8.2 and 9.1) | `code/docs/test-map.md` |
| The answer check of the 80 questions, with the answers, the passages they cite and the grade of each (Section 9.1) | `code/docs/probes/2026-12-11-question-set-answers/` (`results.jsonl`, `grades.jsonl`, `grades.md`) |
| The security checks: injection attempts and HTTP checks of the deployment (Section 9.1) | `code/docs/runs/security/` (`2026-12-11-injection/`, `2026-12-11-injection-open-gate/`, `2026-12-11-http/`), with the check in `code/packages/eval/src/cli/injection-check.ts` |
| The accessibility checks, the container statistics and the browser tests (Sections 8.2 and 9.1) | `code/docs/runs/accessibility/`, `code/docs/runs/nfr9/` and `code/docs/runs/tests/`, with the tests in `code/apps/web/e2e/` (`README.md` first) |
| The frozen snapshot of public documents (Section 2.2) | `corpus/` with `snapshot-manifest.json` and `_downloads.json` (URLs, retrieval dates, checksums), the block dump in `corpus/dump/` and the inventory `code/docs/sources.md` |
| The application sources and how to run them | `code/README.md`, `code/apps/`, `code/packages/` |
| The LaTeX sources of the thesis | `thesis/` (`main.tex`; the cited papers and the signed scans of the forms are not included, so `main.tex` builds the typeset forms with the option `allowunsigned`) |
| The presentation of the thesis | `presentation/thesis-presentation.pptx` |

No credential is included: the application reads its keys from an env file
that is not part of the archive. The author's student identifiers and the
addresses of the site's accounts are replaced by "withheld" and by example
addresses; the forms of the submitted PDF carry the real values.
