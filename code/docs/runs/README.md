# Run records

The measurements behind chapters 8 and 9 of the thesis. The method is in `docs/evaluation-method.md`. Every run folder holds `manifest.json` (build, method, models and the providers that served them, question-set and snapshot checksums, code commit, machine, seed), the per-question results in JSON and CSV, and `summary.md`. A comparison folder holds `comparison.md`, `.json` and `.csv`.

Every figure of chapter 9 is read on all 80 questions of the set (`docs/evaluation-method.md`, section 1). Those figures are in `all-questions/`. Each run there joins two recorded runs of one configuration, one on 22 questions and one on the other 58, by the part label of the question file, by `evaluate merge`; the manifest of a joined run names both (`mergedFrom`). The merge checks that both share the question file, the snapshot, the build, the configuration and the code tag, and a repeated run returned the same ranked lists for every question, so a joined run equals a run on all questions.

| Folder of `all-questions/` | What it holds | Thesis |
|---|---|---|
| `chunking/` | Five chunk configurations under BM25, dense and hybrid, multilingual-e5-large, with a comparison per method | Figure 9.1 |
| `model/` | Three embedding models on `fixed-384-0`, dense and hybrid, with the language strata | Table 9.2 |
| `method/` | Each method with and without reranking on `fixed-384-0`, multilingual-e5-large, the reranker reading 512 tokens of each candidate as in every other run (`-rerank512`), with the strata and the arms that meet NFR4; the arms `-rerank` with the reranker reading 256 tokens are kept as the earlier record | Table 9.3 |
| `wider/` | Qwen3-Embedding-4B and dense retrieval, with and without reranking, on every chunk configuration, and their comparisons | Table 9.4 |
| `translation/` | The query translation on the common base and on the production configuration | Section 9.2 |
| `gate/` | The calibration of each gate on all 80 questions; the common base is gated on `reranker-fixed-384-0-e5_large-dense-rerank512` | Section 9.2 |
| `k-sweep/` | The fusion constant at 5, 20 and 60 (k = 10 is in `chunking/`) | Section 9.2 |
| `production-against-base/` | The production configuration against the common base | Section 9.2 |

The source runs keep the folders they were recorded in. Their names come from the run label that the evaluation command writes into each manifest and summary (`--stage`), so a summary may open with "Stage 1", "Stage 2" or "Stage 3":

| Folder | What it holds |
|---|---|
| `stage1/`, `stage2/`, `stage3/` (top-level runs) | The chunking, model and method runs on the 58 questions |
| `stage3/qwen3-2026-12-09/`, `stage3/qwen3-chunks-2026-12-09/`, `stage3/records-2026-12-10/` | The wider runs on the 58 questions |
| `calibration/` | The same configurations on the 22 questions |
| `k-sweep/2026-10-28/`, `k-sweep/evaluation-split/` | The fusion-constant runs on the 22 and on the 58 questions |
| `translation/` | The translation runs on the 58 questions |
| `bge-m3-deepinfra/` | BGE-M3 with its queries embedded by DeepInfra on both parts, as its pinned provider was down, with the check that every metric equals that of the recorded Parasail runs |
| `neptun-client-requests/` | The requests the official Neptun student web sent in the author's browser, against the adapter's endpoints (Appendix A) |
| `describe/`, `builds.json`, `dry-run-2026-10-19/` | The description of the question set, the sizes of the index builds, and the dry run of the evaluation chain (not a result) |
| `latency/`, `rerank-timing/`, `security/`, `accessibility/`, `nfr9/`, `tests/`, `personal-form/` | Retrieval latency, reranker timings, security, accessibility, container use, browser tests and the tool-choice check |

The three `-rerank512` arms of `all-questions/method/` were run on all 80 questions at once (`--split all`). Two of their manifests carry the dirty flag: the uncommitted changes were in the thesis text, the slides and this documentation, which the flag counts because it reads the status of the whole repository, and in no file that a run executes; their comparisons were therefore made with `--allow-dirty`.

In a `comparison.md`, the "Leader" line names the configuration with the highest mean before the MRR@10 tie-break, and the "Selected" line is an output of the evaluation command that the thesis does not use. The thesis names as winner the highest mean, MRR@10 breaking a tie, and the production configuration is the overall winner of `all-questions/wider/`.
