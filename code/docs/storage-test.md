# Storage acceptance test

Written on Thu 15 Oct 2026, before the test was run; sections 8 to 10 record the run of Mon 19 Oct 2026 and its follow-up. The test ran on Mon 19 Oct 2026 (week 8, the student's decision) and settles item 1 of Section 13 of `architecture.md`: whether the vector store is PostgreSQL with pgvector and the lexical index the application's BM25 files, or whether Qdrant is tried. The design names three concerns, rebuild cost, filtering and simplicity (Section 13, item 1). Where it gives no number, the thresholds below are chosen here, and they are not changed after the test has run. The script is `packages/eval/src/cli/storage-test.ts`; its pure parts are in `packages/eval/src/storage/` with their tests.

## 1. Configuration fixed for the test

| Part | Value |
|---|---|
| Corpus | The two frozen block dumps (`corpus/dump/snapshot-2026-10-12.jsonl`, 14 documents; `corpus/dump/subjects-2026-10-14.jsonl`, 89 subject pages), checked against `corpus/snapshot-manifest.json` before use: 103 document versions, 10,199 blocks |
| Chunk configuration | `structure-512-64`, the MVP default: structure-aware, cap 512 tokens, overlap 64, XLM-R tokeniser `FacebookAI/xlm-roberta-base@e73636d4` (Section 5.4) |
| Embedding configuration | `e5_large`: `intfloat/multilingual-e5-large`, 1024 dimensions, `passage: ` and `query: ` prefixes, pinned to DeepInfra on OpenRouter with the routing policy of Section 7.7, vectors cached in `code/.cache/embeddings/e5_large.jsonl` |
| Vector store | `chunk_embedding_e5_large` on the KVM8 (`rag-db`, PostgreSQL 17.11, pgvector 0.8.6, limit 2 CPUs and 4 GB), HNSW cosine, M = 16, ef_construction = 64; queries with `ef_search = 100` and `iterative_scan = strict_order`, as `packages/db/src/dense.ts` set them at the time (raised to 200 by section 10) |
| Lexical index | Okapi BM25 (k1 = 1.2, b = 0.75), one gzip JSON file per generation (Section 5.6), written to `code/.cache/storage-test/<run>/` |
| Retrieval | The application's `retrieve()` with the MVP settings: hybrid, N = 30 per branch, RRF k = 10, no reranking, the dense branch once per corpus language |
| Test metadata | Document type, language, programme and validity per document, fixed in `packages/eval/src/storage/corpus.ts` for the test only (the registry is not built yet) |
| Queries | 50 queries of 12 words cut from chunk bodies drawn with the seeded generator (seed 20261019), so no question of the evaluation set is used |
| Filter sets | none; date 2026-10-19; programme and date; regulations and date; subject sheets and curricula of the programme; calendars and date (the narrowest set) |

The rows are loaded under a source named `storage-acceptance-test` and deleted at the end of every run (`--keep` keeps them). The database held no documents before the test, so nothing else is in the tables it measures.

## 2. Procedure

1. Check the two dumps and every document version against the frozen manifest.
2. Chunk all 103 documents twice; time the first pass and compare the two chunk sets.
3. Embed the chunks and the 50 queries through the embedder and its vector cache (real run only).
4. Insert the source, documents, versions and chunks, then the vectors in batches with the HNSW index in place; then rebuild the HNSW index in full (`REINDEX`).
5. Build the BM25 index, write the file, load it back.
6. For every query, filter set and language, run the dense query three ways and compare the lists: as the application runs it (`packages/db/src/dense.ts`, the planner chooses the plan), with the HNSW path forced (sequential scan and sort off for the transaction), and exact (index scans off). The forced path is needed because at the size of the snapshot the planner chooses an exact sequential scan (section 6), so the application's own query would not exercise the index; the forced path measures the index as it will be used once the corpus grows past that crossover.
7. Check BM25 filtering during scoring against scoring everything and filtering afterwards.
8. Check that the file, the vector table and the chunk rows hold the same chunks.
9. Run the 300 hybrid requests (50 queries, six filter sets) twice after a warm-up of ten, with the query vectors given, and compare the two passes; measure the server-side time of every dense query with `EXPLAIN ANALYZE`, on the application's path and on the forced HNSW path, record which plans used the HNSW index, and measure the round trip of the tunnel.
10. Rebuild the BM25 file from the chunk rows read back from the database.
11. On the server, over SSH (`deploy/restore-check.sh`): dump the database with `pg_dump`, restore it into a scratch database in the same container, compare the chunk rows, the vector rows and their checksum, check that the HNSW index came back, drop the scratch database; read the container's memory and its peak.
12. Write the result record to `docs/storage-test/<date>-<dry-run|real-run>.json` and delete the test rows.

## 3. Criteria

| Id | Concern | Criterion | Threshold |
|---|---|---|---|
| R1 | Rebuild cost | Chunking of both dumps on the laptop | at most 300 s |
| R2 | Rebuild cost | Insert of the rows and vectors through the tunnel, HNSW index in place | at most 600 s |
| R3 | Rebuild cost | Full HNSW rebuild on the KVM8 | at most 300 s |
| R4 | Rebuild cost | Embedding of the chunks and queries (real run only) | at most USD 0.05 and 45 min |
| B1 | Rebuild cost | BM25 index build | at most 60 s |
| B2 | Rebuild cost | BM25 file load (read, gunzip, parse, validate) | at most 5 s |
| B3 | Simplicity | BM25 file size | at most 50 MB |
| F1 | Filtering | HNSW recall@30 against exact search, for each filter set and language, with the HNSW path forced; every forced plan must use the HNSW index | mean at least 0.95 in every filter set, no list below 0.80 |
| F2 | Filtering | Every filtered list, on the application's path and on the forced HNSW path, as long as the exact list, min(N, chunks passing the filter) | all lists |
| F3 | Filtering | BM25 top 30 with the filters applied in scoring equals scoring everything and filtering afterwards | all requests |
| F4 | Filtering | The BM25 file, the vector table and the chunk rows hold the same chunk ids | equal |
| L1 | Filtering | Server-side time of one filtered dense query on the application's path (planning and execution), 95th percentile | at most 50 ms |
| L2 | Simplicity | BM25 search in the application process, 95th percentile (laptop) | at most 50 ms |
| D1 | Rebuild cost | Two chunking passes give the same chunk set; two passes of the 300 requests give identical BM25, dense and fused rankings | all identical |
| K1 | Rebuild cost | Backup and restore: `pg_dump` and `pg_restore` into a scratch database within 300 s, with equal chunk and vector counts, an equal vector checksum and the HNSW index restored; the BM25 file rebuilt from the database rows is byte-identical, so a lost file is recovered from the dump | all |
| S1 | Simplicity | No migration, no new table and no new service needed; the database container's memory peak stays below its 4 GB limit | unchanged, below the limit |

Why these thresholds. R1 to R3 bound a full re-index at a few minutes: the evaluation needs up to nine index builds (Section 10.2) and the deployment must rebuild after a change without a maintenance window. R4 is ten times the estimate of section 5 below. F1 and F2 test the reason the design chose iterative scans (Section 4.1): a post-filtered approximate index returns too few rows for a narrow filter, which would break the promise of Section 6.2 that each branch returns N candidates that satisfy the filters; 0.95 is a common recall target for HNSW at this ef_search, and the floor of 0.80 catches a filter set the mean hides. L1 and L2 keep retrieval far below the provider's embedding and generation time, which dominate an answer. The latency through the tunnel is recorded but has no threshold, because it measures the laptop's network; the production latency is measured on the server in week 11 (Section 11). D1 is required by the evaluation, whose runs must be repeatable from the manifest. K1 follows from Sections 5.6 and 11: the dump holds the vectors, and the BM25 file must be recoverable from the database alone.

## 4. Decision rule

pgvector with the application BM25 files is accepted when every criterion passes. If a criterion fails, Qdrant (with its sparse vectors as the lexical index) is tried on that criterion only, in about 1 h, as Section 13 provides, and the result is recorded beside this one. A dry run decides nothing: its vectors are random, so F1, L1 and D1 on a dry run check the procedure, not the store.

## 5. Cost and time of the real run

The chunker's token counts are exact for multilingual-e5-large, which uses the same XLM-R tokeniser, and include the passage prefix and the two special tokens of every chunk. Measured by the dry run below: 1,464 chunks with 422,610 tokens, and 50 queries with 1,354 tokens, 423,964 tokens in all. At USD 0.01 per million tokens on DeepInfra (Section 5.5) the real run costs about USD 0.0042, and at the 560 tokens per second of the model check (one request at a time, batches of 32) it takes about 12.6 min, a quarter of the threshold of R4 in time and a twelfth of it in cost. The vectors are cached, so the chunking-comparison build of the same configuration and any second run of this test reuse them without cost. No other step calls a model.

## 6. Dry run, Thu 15 Oct 2026

Labelled as a dry run: the vectors are seeded random unit vectors (seed 20261019), each query vector is the vector of its source chunk moved by noise, and no model was called. Run from the laptop (Intel Core i7-14650HX, 64 GB, Windows 11, Node.js 24.21.0) through the SSH tunnel to the KVM8 (round trip p50 45 ms), on commit `26dff4c` with the test script uncommitted. The record is `docs/storage-test/2026-10-15-dry-run.json`; the 103 test documents with their versions, chunks and vectors were deleted at the end. The whole run took about 12 min.

| Id | Measured (dry run) | Outcome |
|---|---|---|
| R1 | 1.95 s for 103 documents, 1,464 chunks (second pass 1.87 s) | pass |
| R2 | 14.3 s (rows 1.7 s, vectors 12.7 s in batches of 50) | pass |
| R3 | 0.78 s | pass |
| R4 | not run; estimate 423,964 tokens, USD 0.0042, 12.6 min | not run |
| B1 | 0.15 s | pass |
| B2 | 0.05 s | pass |
| B3 | 0.24 MB | pass |
| F1 | forced HNSW path: mean recall 0.959 to 0.997 per filter set (lowest: no filter), lowest list 0.667; HNSW in 600 of 600 forced plans | fail |
| F2 | 599 of 600 lists complete | fail |
| F3 | 300 of 300 | pass |
| F4 | equal | pass |
| L1 | p95 14.7 ms (p50 7.4 ms) | pass |
| L2 | p95 0.31 ms | pass |
| D1 | chunk set equal; BM25, dense and fused rankings identical in 300 of 300 requests | pass |
| K1 | dump 1.5 s (7.5 MB), restore 1.9 s; 1,464 of 1,464 chunk and vector rows, checksum equal, HNSW index restored; BM25 file rebuilt from the rows byte-identical | pass |
| S1 | migrations 4 and tables 27 before and after; memory peak of `rag-db` 392 MB of 4,096 MB | pass |

What the dry run shows:

1. The procedure runs end to end through the tunnel, including the restore check on the server and the cleanup, and the figures of rebuild cost, the BM25 file and the backup path are far inside their thresholds. They do not depend on the vectors' values, so the real run should give the same order.
2. On the application's path the planner chose an exact sequential scan in all 600 dense queries (0 of 600 plans used the HNSW index): at 1,464 chunks, scanning the table is cheaper than the index, and the result is exact (recall 1.0) at a p95 of 14.7 ms. This is why F1 forces the HNSW path; without it the test would not measure the index at all.
3. On the forced HNSW path the random vectors miss F1 and F2: the lowest list reached 0.667, and one list of the narrowest filter set (calendars, three eligible chunks) returned two of the three. Uniform random vectors in 1024 dimensions have no cluster structure and are the hardest case for an HNSW graph, so this says nothing about the real embeddings. It shows that the two criteria can fail and are measured. If they fail on Mon 19 Oct, the decision rule of section 4 applies to F1 and F2; the application's own path stays exact while the corpus is this small.
4. Through the tunnel one hybrid request took p50 553 ms and p95 801 ms, almost all of it the round trips of two dense transactions over a 45 ms link; the server-side part is the 8 ms of L1, and BM25 adds 0.2 ms. This figure is recorded without a threshold, as section 3 says.
5. Sizes: the vector table with its indexes 19.7 MB, of which the HNSW index 11.4 MB; the chunk rows 2.6 MB; the BM25 file 246 KiB.
6. The first attempt, with statements of 250 vectors (about 5 MB each), stalled in the tunnel and left an open transaction that blocked the `REINDEX`; it was ended on the server with `pg_terminate_backend`, and its rows were deleted by `--replace`. Statements now carry 50 vectors written with nine significant digits, the precision of float32 (about 0.7 MB each). With them, a short run (five queries, without the backup step) through `tools/tunnel.ps1` passed the load and the measurements as well.

## 7. Running it

```bash
# laptop, with the tunnel open (tools/tunnel.ps1)
pnpm --filter @rag/eval storage-test --dry-run    # no model call, random unit vectors
pnpm --filter @rag/eval storage-test --real       # Mon 19 Oct: embeds through OpenRouter (cached)
```

Options: `--queries N` (50), `--keep` (keep the test rows), `--replace` (delete the rows of an interrupted run first), `--skip-backup` (no SSH step). The script refuses to start while rows of an earlier test are present, and it needs `SERVER_HOST`, `SERVER_USER` and `kvm8.key` for the backup step.

## 8. Real run, Mon 19 Oct 2026

Run three times from the laptop through the tunnel on commit `d4f4a26` with the day's uncommitted work (the record names the state). The first run embedded the 1,464 chunks and the 50 queries through DeepInfra (the only paid step, about USD 0.004, 178 s) and loaded them, then failed in the recall measurement: Prisma's two-second limit to start a transaction expired, because the laptop was building four parts of the application at the same time and the tunnel's round trip had grown to about 130 ms. The limit was raised to 30 s on the database client (`packages/db/src/client.ts`), the second run lost the tunnel before it started, and the third run, with the vectors read from the cache, is the record: `docs/storage-test/2026-10-19-real-run.json`, started 08:51 UTC, finished 09:10 UTC, about 19 min of which 9.4 min is the `EXPLAIN ANALYZE` pass. The 103 test documents were deleted at the end.

| Id | Measured (real run) | Outcome |
|---|---|---|
| R1 | 2.25 s | pass |
| R2 | 21.48 s | pass |
| R3 | 0.48 s | pass |
| R4 | USD 0.0000, 0.1 min | pass |
| B1 | 0.15 s | pass |
| B2 | 0.05 s | pass |
| B3 | 0.24 MB | pass |
| F1 | mean 0.975 (lowest set), min 0.500; HNSW in 600 of 600 forced plans | fail |
| F2 | 600 of 600 | pass |
| F3 | 300 of 300 | pass |
| F4 | equal | pass |
| L1 | 12.89 ms | pass |
| L2 | 0.611 ms | pass |
| D1 | chunk set equal; identical BM25 300, dense 300, fused 300 of 300 | pass |
| K1 | 3.2 s; vectors 1464/1464, checksum equal, HNSW restored; BM25 rebuild byte-identical | pass |
| S1 | migrations 4 -> 4, tables 27 -> 27, memory peak 350.05 of 4096 MB | pass |

Verdict by the rule of section 4: **rejected**, on F1 alone. The other fifteen criteria pass, most of them far inside their thresholds. What F1 shows:

1. On the application's own path the planner chose an exact sequential scan in all 600 queries, as in the dry run, with recall 0.998 to 1.0 and a server-side p95 of 12.9 ms (L1). At 1,464 chunks the table is cheaper to scan than the index, and the result is exact.
2. On the forced HNSW path the mean recall per filter set is 0.975 to 1.0, above the 0.95 of the criterion in every set, and every list is complete (F2). The floor fails: a few single lists fall to 0.50 and 0.53, in the unfiltered set and in the date set as well as in the filtered ones, so the misses are not caused by the filters. They are the approximate index at `ef_search = 100` on this corpus, whose chunks come in near-duplicates (the two language versions of a regulation, the curriculum as PDF and as spreadsheet, 89 subject pages on one template): among thirty neighbours of almost equal similarity the graph search returns a different subset from the exact scan. The follow-up of section 9 measures this.
3. The narrowest set (calendars and the date, 1.5 eligible chunks on average) reached recall 1.0 on both paths, which is the case the criterion was written for.

## 9. Follow-up of F1 by the decision rule, Mon 19 Oct 2026

Section 4 says that a failed criterion is tried on Qdrant, on that criterion only, and the result recorded beside the first. `packages/eval/src/cli/storage-test-f1.ts` does that, and adds two measurements that the rule does not name, labelled as extras: pgvector at `ef_search` 200 and 400 on the same forced HNSW path, and the similarity loss of every approximate list (the similarity of its last neighbour below that of the exact list's last neighbour, so a loss near zero means that a missed id was replaced by an equally close one). It reads the vectors from the vector table that the build of structure-512-64 with e5_large wrote that afternoon, so both stores search the same 1,464 vectors; the 50 queries are cut from the chunk bodies with the seeded generator in the same way, over the rows in document and chunk order, so their texts differ from those of section 8. Qdrant ran as a throwaway container on the KVM8 (`qdrant/qdrant:v1.15.4`, 1 CPU, 2 GB, bound to localhost) with the same graph parameters, its full-scan and indexing thresholds at the smallest value it accepts (10 KB) so that it builds and uses the graph for a collection this small, payload indexes on the five filter fields, and the test filters expressed as payload conditions; it was removed afterwards. Record: `docs/storage-test/2026-10-19-f1-check.json`.

| Filter set | pgvector ef 100: mean / min / lists below 0.80 | pgvector ef 200 | pgvector ef 400 | Qdrant hnsw_ef 100 | Largest similarity loss, pgvector ef 100 / Qdrant |
|---|---|---|---|---|---|
| none | 0.966 / 0.667 / 2 | 0.976 / 0.800 / 0 | 0.981 / 0.800 / 0 | 0.985 / 0.867 / 0 | 0.0030 / 0.0000 |
| date | 0.966 / 0.667 / 2 | 0.976 / 0.800 / 0 | 0.981 / 0.800 / 0 | 0.984 / 0.833 / 0 | 0.0030 / 0.0000 |
| programme+date | 0.968 / 0.667 / 1 | 0.978 / 0.833 / 0 | 0.986 / 0.867 / 0 | 0.983 / 0.800 / 0 | 0.0030 / 0.0000 |
| regulation+date | 0.972 / 0.700 / 1 | 0.981 / 0.800 / 0 | 0.988 / 0.800 / 0 | 0.987 / 0.833 / 0 | 0.0020 / 0.0000 |
| subject+curriculum+programme | 0.990 / 0.867 / 0 | 0.996 / 0.900 / 0 | 1.000 / 1.000 / 0 | 1.000 / 0.967 / 0 | 0.0010 / 0.0000 |
| calendar+date | 1.000 / 1.000 / 0 | 1.000 / 1.000 / 0 | 1.000 / 1.000 / 0 | 1.000 / 1.000 / 0 | 0.0000 / 0.0000 |

pgvector at `ef_search = 100` (the criterion as written, on new queries): lowest set mean 0.966, lowest list 0.667, 6 of 600 lists below the floor, largest similarity loss 0.0030. At `ef_search = 200`: lowest list 0.800, 0 lists below the floor, largest loss 0.0030; at 400: lowest list 0.800, 0 below, largest loss 0.0010. Qdrant 1.15.4 on the same 1,464 vectors, with the same graph parameters (M = 16, ef_construction = 64) and `hnsw_ef = 100`, passes the criterion as written: lowest set mean 0.983, lowest list 0.800, 0 of 600 lists below 0.80, largest similarity loss 0.0003; its exact lists equalled pgvector's in 538 of 600 cases, so the two stores read the filters alike.

What this shows. The ids an approximate list misses are replaced by neighbours whose cosine similarity is within 0.003 of the exact ones, so the context a query retrieves is the same to within that margin whichever store serves it. The floor of 0.80 on ids is failed by pgvector's graph at `ef_search = 100` on this corpus and passed by Qdrant's graph at the same parameters, with its lowest list exactly at the floor; doubling `ef_search` to 200, a query-time setting that costs no rebuild, brings every pgvector list to the floor or above as well. The 62 cases whose exact lists differ between the stores are not analysed here; the near-duplicate chunks of the corpus give many neighbours of equal similarity at the cut, and the two stores need not order such ties alike.

## 10. Decision

Proposed from the records above, for the student's confirmation (the storage decision is the student's): PostgreSQL with pgvector and the application BM25 files stay, as the design assumed. The acceptance test as written was failed on one criterion, F1's per-list floor, and the record says so; the follow-up required by the rule was run, and its result is recorded beside the first: Qdrant passes that criterion at the same graph parameters, and pgvector passes it at `ef_search = 200`. The two options are therefore both open, and the proposal rests on what the failure measures and what a change would cost. The similarity loss shows that the lists of the two stores are equivalent to within 0.003 of cosine similarity, so the floor on ids separates the stores by their tie handling among near-duplicate chunks rather than by the context they retrieve. Moving to Qdrant would add a service to the Compose project and move the lexical index into its sparse vectors, replacing the tested BM25 files and the filter record they carry (Section 5.6 of the design note), for a difference the measurement puts inside that margin. The production query sets `hnsw.ef_search = 200` instead of 100 (`packages/db/src/dense.ts`), the smallest value at which no list fell below the floor, applied once the student confirms; the forced-path p95 of L1 has room for it (31 ms at ef 100 against the 50 ms threshold), and the application's own path stays exact until the corpus grows past the planner's crossover. Chapter 6 reports the test with the failed criterion and the follow-up, and chapter 9.5 names the per-list floor on an approximate index as a criterion that an exact scan satisfies and an HNSW graph at a fixed `ef_search` need not.

Confirmed by the student on Mon 19 Oct 2026, the afternoon of the test: PostgreSQL with pgvector and the application BM25 files, `hnsw.ef_search = 200`. The constant in `packages/db/src/dense.ts` was changed the same day and the web application redeployed with it, so every dense query of the walking skeleton and of the evaluation runs from then on uses 200; the dry run of the evaluation chain earlier that afternoon (`docs/runs/dry-run-2026-10-19/`) ran at 100 and says so in its manifests. Qdrant is not used.
