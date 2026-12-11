// The storage acceptance test (docs/storage-test.md; architecture.md, Section 13, item 1).
// Usage: pnpm --filter @rag/eval storage-test (--dry-run | --real) [--queries 50] [--keep] [--replace] [--skip-backup]
//
// It cuts the chunks of the frozen block dumps with the MVP chunk configuration, embeds them with the
// MVP embedding configuration through the embedder and its vector cache (--real only; --dry-run uses
// seeded random unit vectors and makes no model call), loads them into pgvector under a test source,
// builds the BM25 index file, measures the criteria and writes a result record to
// docs/storage-test/. The rows it inserted are deleted at the end unless --keep is given.

import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createDb, createDenseSearcher, denseSearchSql, HNSW_EF_SEARCH, MVP_ACTIVE_CONFIGURATION, vectorTableName, type Db } from '@rag/db';
import { chunkDocument, DEFAULT_PASSAGE_PREFIX, documentsFromDump, loadTokeniser, mimeTypeOf, SNAPSHOT_DOCUMENTS, SNAPSHOT_PROGRAMME as TEST_PROGRAMME, SPECIAL_TOKENS, subjectPageMeta, type SnapshotDocumentMeta as TestDocumentMeta, type SubjectPageEntry } from '@rag/ingestion';
import { createEmbedderFromSettings, openFileVectorCache, VECTOR_CACHE_DIR } from '@rag/models';
import { buildBm25Index, MVP_RETRIEVAL, readIndexFile, retrieve, searchBm25, writeIndexFile, type IndexableChunk } from '@rag/retrieval';
import { chunkEmbeddingText, matchesFilters, readProjectEnv, type Chunk, type DocumentType, type Language, type RetrievalFilters } from '@rag/shared';
import { canonicalJson, codeState, fileChecksum, machineInfo } from '../manifest.ts';
import { seededRandom } from '../stats.ts';
import { runRestoreCheck, type RestoreCheck } from '../storage/backup.ts';
import {
  criterion,
  distribution,
  embeddingCost,
  filterSets,
  nearbyVector,
  randomUnitVector,
  recallAgainst,
  sameList,
  sampleQueries,
  TEST_SEED,
  THRESHOLDS,
  verdict,
  type CriterionResult,
  type TestQuery
} from '../storage/measures.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const DUMPS = [
  { path: 'corpus/dump/snapshot-2026-10-12.jsonl', files: 'corpus' },
  { path: 'corpus/dump/subjects-2026-10-14.jsonl', files: 'corpus/subjects' }
];
const MANIFEST = 'corpus/snapshot-manifest.json';
const SUBJECT_INDEX = 'corpus/subjects/_snapshot.json';
const TEST_SOURCE_NAME = 'storage-acceptance-test';
const CHUNK_CONFIGURATION = MVP_ACTIVE_CONFIGURATION.chunkConfiguration;
const EMBEDDING_CONFIGURATION = MVP_ACTIVE_CONFIGURATION.embeddingConfiguration;
const DRY_RUN_QUERY_NOISE = 0.8;
// Vectors per INSERT, which keeps each statement under about 1 MB on its way through the tunnel
const VECTOR_BATCH = 50;
// Nine significant digits give back a float32 exactly, the precision pgvector stores
const vectorText = (vector: readonly number[]) => `[${vector.map(x => Number(x.toPrecision(9))).join(',')}]`;

interface Options {
  dryRun: boolean;
  queries: number;
  keep: boolean;
  replace: boolean;
  skipBackup: boolean;
}

function parseArgs(argv: readonly string[]): Options {
  const known = new Set(['--dry-run', '--real', '--keep', '--replace', '--skip-backup', '--queries']);
  for (const arg of argv) if (arg.startsWith('--') && !known.has(arg)) throw new Error(`unknown option ${arg}`);
  const dryRun = argv.includes('--dry-run');
  if (dryRun === argv.includes('--real')) throw new Error('give exactly one of --dry-run (no model call) and --real (embeds through OpenRouter)');
  const at = argv.indexOf('--queries');
  const queries = at >= 0 ? Number(argv[at + 1]) : 50;
  if (!Number.isInteger(queries) || queries < 1) throw new Error('--queries takes a positive integer');
  return { dryRun, queries, keep: argv.includes('--keep'), replace: argv.includes('--replace'), skipBackup: argv.includes('--skip-backup') };
}

const seconds = (start: number) => Math.round((performance.now() - start) / 10) / 100;
const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const log = (message: string) => console.error(`[storage-test] ${message}`);

// Runs the tasks with at most `limit` in flight
async function pool<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await task(items[i]!);
      }
    })
  );
  return results;
}

interface TestDocument {
  file: string;
  path: string;
  sha256: string;
  meta: TestDocumentMeta;
  chunks: Chunk[];
  documentId: string;
  versionId: string;
}

interface TestChunk {
  id: string;
  document: TestDocument;
  chunk: Chunk;
  embeddingText: string;
}

function loadCorpus(): { documents: Array<Omit<TestDocument, 'chunks'>>; parsed: Map<string, ReturnType<typeof documentsFromDump>[number]['parsed']> } {
  const manifest = JSON.parse(readFileSync(join(CODE_ROOT, MANIFEST), 'utf8')) as { files: Array<{ path: string; sha256: string }> };
  const subjects = new Map(
    (JSON.parse(readFileSync(join(CODE_ROOT, SUBJECT_INDEX), 'utf8')) as { kept: SubjectPageEntry[] }).kept.map(entry => [entry.file, entry])
  );
  const documents: Array<Omit<TestDocument, 'chunks'>> = [];
  const parsed = new Map<string, ReturnType<typeof documentsFromDump>[number]['parsed']>();
  for (const dump of DUMPS) {
    const recorded = manifest.files.find(file => file.path === dump.path)?.sha256;
    const actual = fileChecksum(join(CODE_ROOT, dump.path));
    if (recorded !== actual) throw new Error(`${dump.path} does not match the frozen snapshot (${MANIFEST})`);
    for (const doc of documentsFromDump(readFileSync(join(CODE_ROOT, dump.path), 'utf8'))) {
      const subject = subjects.get(doc.file);
      const meta = SNAPSHOT_DOCUMENTS[doc.file] ?? (subject ? subjectPageMeta(subject) : undefined);
      if (!meta) throw new Error(`no test metadata for ${doc.file}`);
      const path = `${dump.files}/${doc.file}`;
      const frozen = manifest.files.find(file => file.path === path)?.sha256;
      if (frozen !== doc.sha256) throw new Error(`${path} in the dump is not the frozen version`);
      documents.push({ file: doc.file, path, sha256: doc.sha256, meta, documentId: randomUUID(), versionId: randomUUID() });
      parsed.set(doc.file, doc.parsed);
    }
  }
  return { documents, parsed };
}

// The BM25 record of a chunk, from the fields the Chunk row holds, so that the file built from the
// chunker's output and the file rebuilt from the database rows are the same bytes
function indexable(row: { id: string; language: Language; headingPath: string[]; text: string; programmes: string[]; documentType: DocumentType; validFrom: string | null; validTo: string | null; tags: string[]; documentVersionId: string }): IndexableChunk {
  return {
    chunkId: row.id,
    language: row.language,
    text: chunkEmbeddingText(row.headingPath, row.text),
    filters: { programmes: row.programmes, documentType: row.documentType, validFrom: row.validFrom, validTo: row.validTo, language: row.language, tags: row.tags, documentVersionId: row.documentVersionId }
  };
}

const byId = (x: { id: string } | IndexableChunk, y: { id: string } | IndexableChunk) => {
  const a = 'chunkId' in x ? x.chunkId : x.id;
  const b = 'chunkId' in y ? y.chunkId : y.id;
  return a < b ? -1 : a > b ? 1 : 0;
};

function bm25Bytes(chunks: readonly IndexableChunk[], generation: number): Buffer {
  const index = buildBm25Index([...chunks].sort(byId), { chunkConfiguration: CHUNK_CONFIGURATION, generation });
  return gzipSync(Buffer.from(JSON.stringify(index), 'utf8'));
}

async function cleanup(db: Db): Promise<number> {
  const sources = await db.source.findMany({ where: { name: TEST_SOURCE_NAME }, select: { id: true } });
  if (sources.length === 0) return 0;
  const ids = sources.map(source => source.id);
  // Chunks and their vectors go with the versions (ON DELETE CASCADE); the current-version and
  // language links are cleared first, since they point between the rows being deleted
  await db.document.updateMany({ where: { sourceId: { in: ids } }, data: { currentVersionId: null, languageVersionId: null } });
  const deleted = await db.document.deleteMany({ where: { sourceId: { in: ids } } });
  await db.source.deleteMany({ where: { id: { in: ids } } });
  await db.$executeRawUnsafe(`VACUUM (ANALYZE) "${vectorTableName(EMBEDDING_CONFIGURATION)}"`);
  await db.$executeRawUnsafe(`VACUUM (ANALYZE) "Chunk"`);
  return deleted.count;
}

// Planner settings of the ways a dense query runs in the test, applied for one transaction.
// PLANNED is the production path of packages/db/src/dense.ts, where the planner chooses the plan.
// FORCED_HNSW keeps the planner off the sequential scan and the sort, so the HNSW index serves the
// query: at the size of the snapshot the planner prefers an exact sequential scan, and the index is
// measured as it will be used once the corpus grows past that crossover. EXACT is the reference.
const PLANNED: Readonly<Record<string, string>> = { 'hnsw.ef_search': String(HNSW_EF_SEARCH), 'hnsw.iterative_scan': 'strict_order' };
const FORCED_HNSW: Readonly<Record<string, string>> = { ...PLANNED, enable_seqscan: 'off', enable_sort: 'off' };
const EXACT: Readonly<Record<string, string>> = { enable_indexscan: 'off', enable_bitmapscan: 'off' };

type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

// One statement for all settings, so a transaction costs one round trip more than its query
async function applySettings(tx: Tx, settings: Readonly<Record<string, string>>): Promise<void> {
  const names = Object.keys(settings);
  const calls = names.map((_, i) => `set_config($${2 * i + 1}, $${2 * i + 2}, true)`).join(', ');
  await tx.$queryRawUnsafe(`SELECT ${calls}`, ...names.flatMap(name => [name, settings[name]!]));
}

async function denseIds(db: Db, options: Parameters<typeof denseSearchSql>[0], settings: Readonly<Record<string, string>>): Promise<string[]> {
  const { sql, params } = denseSearchSql(options);
  return db.$transaction(async tx => {
    await applySettings(tx, settings);
    const rows = await tx.$queryRawUnsafe<Array<{ chunkId: string }>>(sql, ...params);
    return rows.map(row => row.chunkId);
  });
}

// Server-side planning and execution time of one dense query, and whether its plan used the HNSW index
async function explainDense(db: Db, options: Parameters<typeof denseSearchSql>[0], settings: Readonly<Record<string, string>>): Promise<{ ms: number; hnsw: boolean }> {
  const { sql, params } = denseSearchSql(options);
  return db.$transaction(async tx => {
    await applySettings(tx, settings);
    const rows = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, ...params);
    const raw = Object.values(rows[0] ?? {})[0];
    const plan = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Array<{ 'Planning Time': number; 'Execution Time': number }>;
    return { ms: plan[0]!['Planning Time'] + plan[0]!['Execution Time'], hnsw: JSON.stringify(plan).includes('_embedding_hnsw') };
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const mode = options.dryRun ? 'dry run' : 'real run';
  const startedAt = new Date();
  const env = readProjectEnv();
  log(`${mode}: ${CHUNK_CONFIGURATION} with ${EMBEDDING_CONFIGURATION}, ${options.queries} queries`);

  const db = createDb();
  const record: Record<string, unknown> = { mode, startedAt: startedAt.toISOString() };
  try {
    const existing = await db.source.count({ where: { name: TEST_SOURCE_NAME } });
    if (existing > 0) {
      if (!options.replace) throw new Error(`rows of an earlier test (source "${TEST_SOURCE_NAME}") are in the database: run with --replace to delete them first`);
      log(`deleted ${await cleanup(db)} documents of an earlier test`);
    }
    const chunkConfiguration = await db.chunkConfiguration.findUniqueOrThrow({ where: { name: CHUNK_CONFIGURATION } });
    const embedding = await db.embeddingConfiguration.findUniqueOrThrow({ where: { name: EMBEDDING_CONFIGURATION } });
    const migrationsBefore = Number((await db.$queryRawUnsafe<Array<{ n: bigint }>>('SELECT count(*) AS n FROM "_prisma_migrations"'))[0]!.n);
    const tablesBefore = Number((await db.$queryRawUnsafe<Array<{ n: bigint }>>("SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public'"))[0]!.n);

    // Corpus and chunking (R1, D1)
    const { documents: loaded, parsed } = loadCorpus();
    const tokeniser = await loadTokeniser(chunkConfiguration.tokeniser);
    const context = { tokeniser, passagePrefix: embedding.passagePrefix || DEFAULT_PASSAGE_PREFIX };
    const chunkAll = async () => {
      const out = new Map<string, Chunk[]>();
      for (const doc of loaded) out.set(doc.file, await chunkDocument(parsed.get(doc.file)!, chunkConfiguration, context));
      return out;
    };
    let t = performance.now();
    const firstChunking = await chunkAll();
    const chunkingSeconds = seconds(t);
    t = performance.now();
    const secondChunking = await chunkAll();
    const secondChunkingSeconds = seconds(t);
    const chunkSetHash = (set: Map<string, Chunk[]>) => sha256(canonicalJson(loaded.map(doc => [doc.sha256, set.get(doc.file)])));
    const chunkSetDeterministic = chunkSetHash(firstChunking) === chunkSetHash(secondChunking);
    const documents: TestDocument[] = loaded.map(doc => ({ ...doc, chunks: firstChunking.get(doc.file)! }));
    const chunks: TestChunk[] = documents.flatMap(document =>
      document.chunks.map(chunk => ({ id: randomUUID(), document, chunk, embeddingText: chunkEmbeddingText(chunk.headingPath, chunk.text) }))
    );
    const passageTokens = chunks.reduce((sum, c) => sum + c.chunk.tokenCount, 0);
    log(`${documents.length} documents, ${chunks.length} chunks, ${passageTokens} tokens, chunked in ${chunkingSeconds} s`);

    // Queries, cut from the chunk bodies (no question of the evaluation set is used)
    const queries: TestQuery[] = sampleQueries(
      chunks.map(c => ({ id: c.id, text: c.chunk.text, language: c.document.meta.language })),
      options.queries
    );
    const queryTokens = queries.reduce((sum, q) => sum + tokeniser.countTokens(embedding.queryPrefix + q.text) + SPECIAL_TOKENS, 0);
    const estimate = embeddingCost(passageTokens + queryTokens, EMBEDDING_CONFIGURATION);

    // Embedding (R4): the only step that costs API credit, and only in a real run
    let vectors: number[][];
    let queryVectors: number[][];
    let embeddingRecord: Record<string, unknown>;
    t = performance.now();
    if (options.dryRun) {
      const random = seededRandom(TEST_SEED);
      vectors = chunks.map(() => randomUnitVector(embedding.dimensions, random));
      const indexOf = new Map(chunks.map((c, i) => [c.id, i]));
      queryVectors = queries.map(q => nearbyVector(vectors[indexOf.get(q.sourceChunk)!]!, DRY_RUN_QUERY_NOISE, random));
      embeddingRecord = { model: null, note: `seeded random unit vectors (seed ${TEST_SEED}); queries are the vector of their source chunk moved by noise ${DRY_RUN_QUERY_NOISE}; no model call` };
    } else {
      const embedder = createEmbedderFromSettings(
        {
          name: embedding.name,
          model: embedding.model,
          endpoint: embedding.endpoint,
          provider: embedding.provider,
          dimensions: embedding.dimensions,
          passagePrefix: embedding.passagePrefix,
          queryPrefix: embedding.queryPrefix,
          maxInputTokens: embedding.maxInputTokens
        },
        { apiKey: env.OPENROUTER_API_KEY, cache: openFileVectorCache(join(VECTOR_CACHE_DIR, `${embedding.name}.jsonl`)), countTokens: text => tokeniser.countTokens(text) + SPECIAL_TOKENS }
      );
      const passages = await embedder.embed(chunks.map(c => c.embeddingText), 'passage');
      const asked = await embedder.embed(queries.map(q => q.text), 'query');
      vectors = passages.vectors;
      queryVectors = asked.vectors;
      const tokens = passages.tokens + asked.tokens;
      embeddingRecord = {
        model: embedding.model,
        provider: embedding.provider,
        servedBy: [...new Set([...passages.servedBy, ...asked.servedBy])],
        embedded: passages.embedded + asked.embedded,
        cached: passages.cached + asked.cached,
        truncated: passages.truncated.length,
        reportedTokens: tokens,
        usd: embeddingCost(tokens, EMBEDDING_CONFIGURATION).usd
      };
    }
    const embeddingSeconds = seconds(t);
    log(`vectors ready in ${embeddingSeconds} s`);

    // Load into PostgreSQL with the HNSW index in place (R2), then a full HNSW rebuild (R3)
    const sourceId = randomUUID();
    t = performance.now();
    await db.source.create({ data: { id: sourceId, name: TEST_SOURCE_NAME, kind: 'file', location: 'storage-test:snapshot-2026-10-15', enabled: false } });
    const date = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
    await db.document.createMany({
      data: documents.map(doc => ({
        id: doc.documentId,
        sourceId,
        canonicalUrl: doc.meta.url,
        title: doc.meta.title,
        documentType: doc.meta.documentType,
        programmes: doc.meta.programmes,
        language: doc.meta.language,
        validFrom: date(doc.meta.validFrom),
        validTo: date(doc.meta.validTo),
        status: 'active' as const
      }))
    });
    await db.documentVersion.createMany({
      data: documents.map(doc => ({
        id: doc.versionId,
        documentId: doc.documentId,
        version: 1,
        contentHash: doc.sha256,
        filePath: doc.path,
        mimeType: mimeTypeOf(doc.file),
        pageCount: parsed.get(doc.file)!.pageCount,
        ocrPages: parsed.get(doc.file)!.ocrPages,
        parseStatus: 'parsed' as const
      }))
    });
    await db.$executeRawUnsafe('UPDATE "Document" d SET "currentVersionId" = v."id" FROM "DocumentVersion" v WHERE v."documentId" = d."id" AND d."sourceId" = $1::uuid', sourceId);
    const byFile = new Map(documents.map(doc => [doc.file, doc]));
    for (const doc of documents) {
      if (doc.meta.languageVersionOf) await db.document.update({ where: { id: doc.documentId }, data: { languageVersionId: byFile.get(doc.meta.languageVersionOf)!.documentId } });
    }
    for (let i = 0; i < chunks.length; i += 1000) {
      await db.chunk.createMany({
        data: chunks.slice(i, i + 1000).map(({ id, document, chunk }) => ({
          id,
          documentVersionId: document.versionId,
          chunkConfigurationId: chunkConfiguration.id,
          chunkIndex: chunk.index,
          text: chunk.text,
          tokenCount: chunk.tokenCount,
          contentHash: sha256(chunkEmbeddingText(chunk.headingPath, chunk.text)),
          headingPath: chunk.headingPath,
          sectionNumber: chunk.sectionNumber,
          page: chunk.page,
          bodyStart: chunk.bodyStart,
          bodyEnd: chunk.bodyEnd,
          language: document.meta.language,
          programmes: document.meta.programmes,
          documentType: document.meta.documentType,
          validFrom: date(document.meta.validFrom),
          validTo: date(document.meta.validTo),
          tags: []
        }))
      });
    }
    const rowsSeconds = seconds(t);
    const table = vectorTableName(EMBEDDING_CONFIGURATION);
    const type = `vector(${embedding.dimensions})`;
    t = performance.now();
    for (let i = 0; i < chunks.length; i += VECTOR_BATCH) {
      const batch = chunks.slice(i, i + VECTOR_BATCH);
      await db.$executeRawUnsafe(
        `INSERT INTO "${table}" ("chunk_id", "chunk_configuration_id", "embedding") SELECT x.id, $2::uuid, x.v::${type} FROM unnest($1::uuid[], $3::text[]) AS x(id, v)`,
        batch.map(c => c.id),
        chunkConfiguration.id,
        batch.map((_, j) => vectorText(vectors[i + j]!))
      );
    }
    const vectorsSeconds = seconds(t);
    t = performance.now();
    await db.$executeRawUnsafe(`REINDEX INDEX "${table}_embedding_hnsw"`);
    const reindexSeconds = seconds(t);
    await db.$executeRawUnsafe(`ANALYZE "${table}"`);
    await db.$executeRawUnsafe('ANALYZE "Chunk"');
    log(`loaded: rows ${rowsSeconds} s, vectors ${vectorsSeconds} s, HNSW rebuild ${reindexSeconds} s`);

    // BM25 index file (B1 to B3)
    const directory = join(CODE_ROOT, '.cache', 'storage-test', `${startedAt.toISOString().replace(/[:.]/gu, '-')}-${options.dryRun ? 'dry' : 'real'}`);
    mkdirSync(directory, { recursive: true });
    const records = chunks.map(c =>
      indexable({
        id: c.id,
        language: c.document.meta.language,
        headingPath: c.chunk.headingPath,
        text: c.chunk.text,
        programmes: c.document.meta.programmes,
        documentType: c.document.meta.documentType,
        validFrom: c.document.meta.validFrom,
        validTo: c.document.meta.validTo,
        tags: [],
        documentVersionId: c.document.versionId
      })
    );
    t = performance.now();
    const built = buildBm25Index([...records].sort(byId), { chunkConfiguration: CHUNK_CONFIGURATION, generation: 1 });
    const buildSeconds = seconds(t);
    t = performance.now();
    const file = writeIndexFile(directory, built);
    const writeSeconds = seconds(t);
    const fileBytes = statSync(file).size;
    const heapBefore = process.memoryUsage().heapUsed;
    t = performance.now();
    const bm25 = readIndexFile(directory, CHUNK_CONFIGURATION, 1);
    const loadSeconds = seconds(t);
    const heapDeltaMb = Math.round((process.memoryUsage().heapUsed - heapBefore) / 2 ** 20);
    log(`BM25: built in ${buildSeconds} s, ${Math.round(fileBytes / 1024)} KiB, loaded in ${loadSeconds} s`);

    // Filtered-query behaviour (F1, F2): HNSW against exact search, per filter set and language
    const sets = filterSets(TEST_PROGRAMME);
    const vectorOf = new Map(queries.map((q, i) => [q.text, queryVectors[i]!]));
    const denseOptions = (vector: readonly number[], filters: RetrievalFilters) => ({
      embeddingConfiguration: EMBEDDING_CONFIGURATION,
      dimensions: embedding.dimensions,
      chunkConfigurationId: chunkConfiguration.id,
      vector,
      n: MVP_RETRIEVAL.candidates,
      filters
    });
    const cases = queries.flatMap(query => sets.flatMap(set => (['hu', 'en'] as const).map(language => ({ query, set, language }))));
    t = performance.now();
    const recallRows = await pool(cases, 4, async ({ query, set, language }) => {
      const search = denseOptions(vectorOf.get(query.text)!, { ...set.filters, language });
      const [planned, forced, exact] = await Promise.all([denseIds(db, search, PLANNED), denseIds(db, search, FORCED_HNSW), denseIds(db, search, EXACT)]);
      return {
        set: set.name,
        planned: recallAgainst(planned, exact),
        forced: recallAgainst(forced, exact),
        complete: planned.length === exact.length && forced.length === exact.length,
        eligible: exact.length
      };
    });
    const recallSeconds = seconds(t);
    const recallBySet = Object.fromEntries(
      sets.map(set => {
        const rows = recallRows.filter(row => row.set === set.name);
        return [
          set.name,
          {
            lists: rows.length,
            hnswMeanRecall: distribution(rows.map(r => r.forced)).mean,
            hnswMinRecall: Math.min(...rows.map(r => r.forced)),
            plannedMeanRecall: distribution(rows.map(r => r.planned)).mean,
            complete: rows.filter(r => r.complete).length,
            meanEligible: distribution(rows.map(r => Math.min(r.eligible, MVP_RETRIEVAL.candidates))).mean
          }
        ];
      })
    );
    log(`recall measured in ${recallSeconds} s`);

    // F3: BM25 filtering during scoring equals scoring everything and filtering afterwards
    let bm25Agreement = 0;
    let bm25Cases = 0;
    for (const query of queries) {
      for (const set of sets) {
        const filtered = searchBm25(bm25, query.text, { language: query.language, n: MVP_RETRIEVAL.candidates, filters: set.filters }).map(hit => hit.chunkId);
        const filterOf = new Map(bm25.chunks.map(chunk => [chunk.id, chunk.filters]));
        const after = searchBm25(bm25, query.text, { language: query.language, n: bm25.chunks.length })
          .filter(hit => matchesFilters(filterOf.get(hit.chunkId)!, set.filters))
          .slice(0, MVP_RETRIEVAL.candidates)
          .map(hit => hit.chunkId);
        bm25Cases++;
        if (sameList(filtered, after)) bm25Agreement++;
      }
    }

    // F4: the BM25 file, the vector table and the Chunk rows hold the same chunks
    const vectorIds = (await db.$queryRawUnsafe<Array<{ id: string }>>(`SELECT e."chunk_id"::text AS id FROM "${table}" e JOIN "Chunk" c ON c."id" = e."chunk_id" JOIN "DocumentVersion" v ON v."id" = c."documentVersionId" JOIN "Document" d ON d."id" = v."documentId" WHERE d."sourceId" = $1::uuid`, sourceId)).map(r => r.id).sort();
    const fileIds = bm25.chunks.map(chunk => chunk.id).sort();
    const chunkIds = chunks.map(c => c.id).sort();
    const consistent = sameList(vectorIds, chunkIds) && sameList(fileIds, chunkIds);

    // Latency (L1, L2) and reproducibility (D1): the retrieval function of the application with the
    // query vector given, twice over every query and filter set, after a warm-up
    const deps = { bm25, embedQuery: async (text: string) => vectorOf.get(text)!, dense: createDenseSearcher(db, { embeddingConfiguration: EMBEDDING_CONFIGURATION, chunkConfigurationId: chunkConfiguration.id, dimensions: embedding.dimensions }) };
    const requests = queries.flatMap(query => sets.map(set => ({ query: query.text, language: query.language, filters: set.filters })));
    for (const request of requests.slice(0, 10)) await retrieve(request, MVP_RETRIEVAL, deps);
    const passes: Array<Array<{ bm25: string[]; dense: string[]; fused: string[]; totalMs: number; bm25Ms: number; denseMs: number }>> = [];
    for (let pass = 0; pass < 2; pass++) {
      const results = [];
      for (const request of requests) {
        const { ranked, trace } = await retrieve(request, MVP_RETRIEVAL, deps);
        results.push({ bm25: trace.bm25.map(h => h.chunkId), dense: trace.dense.map(h => h.chunkId), fused: ranked.map(r => r.chunkId), ...trace.timings });
      }
      passes.push(results);
    }
    const [first, second] = passes as [typeof passes[number], typeof passes[number]];
    const identical = (key: 'bm25' | 'dense' | 'fused') => first.filter((r, i) => sameList(r[key], second[i]![key])).length;
    const all = [...first, ...second];
    t = performance.now();
    const explained: Array<{ ms: number; hnsw: boolean }> = [];
    const explainedForced: Array<{ ms: number; hnsw: boolean }> = [];
    for (const { query, set, language } of cases) {
      const search = denseOptions(vectorOf.get(query.text)!, { ...set.filters, language });
      explained.push(await explainDense(db, search, PLANNED));
      explainedForced.push(await explainDense(db, search, FORCED_HNSW));
    }
    const explainSeconds = seconds(t);
    const rtt: number[] = [];
    for (let i = 0; i < 50; i++) {
      const s = performance.now();
      await db.$queryRawUnsafe('SELECT 1');
      rtt.push(performance.now() - s);
    }
    const hnswPlans = Object.fromEntries(
      sets.map(set => [
        set.name,
        {
          planned: cases.filter((c, i) => c.set.name === set.name && explained[i]!.hnsw).length,
          forced: cases.filter((c, i) => c.set.name === set.name && explainedForced[i]!.hnsw).length,
          of: cases.filter(c => c.set.name === set.name).length
        }
      ])
    );
    const forcedAllHnsw = explainedForced.every(e => e.hnsw);
    log(`latency measured; EXPLAIN pass ${explainSeconds} s`);

    // Rebuild of the BM25 file from the Chunk rows (K1): a lost index file is recovered from the database
    const rows = await db.chunk.findMany({
      where: { documentVersion: { document: { sourceId } } },
      select: { id: true, language: true, headingPath: true, text: true, programmes: true, documentType: true, validFrom: true, validTo: true, tags: true, documentVersionId: true }
    });
    const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    const rebuilt = bm25Bytes(rows.map(row => indexable({ ...row, validFrom: iso(row.validFrom), validTo: iso(row.validTo) })), 1);
    const bm25RebuildEqual = sha256(rebuilt) === sha256(readFileSync(file));

    const sizes = (await db.$queryRawUnsafe<Array<Record<string, bigint>>>(`SELECT pg_total_relation_size('"${table}"') AS vectors, pg_relation_size('"${table}_embedding_hnsw"') AS hnsw, pg_total_relation_size('"Chunk"') AS chunks`))[0]!;

    let restore: RestoreCheck | null = null;
    if (!options.skipBackup) {
      log('backup and restore check on the server');
      restore = runRestoreCheck(CODE_ROOT, EMBEDDING_CONFIGURATION);
    }
    const migrationsAfter = Number((await db.$queryRawUnsafe<Array<{ n: bigint }>>('SELECT count(*) AS n FROM "_prisma_migrations"'))[0]!.n);
    const tablesAfter = Number((await db.$queryRawUnsafe<Array<{ n: bigint }>>("SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public'"))[0]!.n);

    const totalMs = distribution(all.map(r => r.totalMs));
    const bm25Ms = distribution(all.map(r => r.bm25Ms));
    const denseMs = distribution(all.map(r => r.denseMs));
    const serverMs = distribution(explained.map(e => e.ms));
    const recallMeans = Object.values(recallBySet).map(r => r.hnswMeanRecall);
    const recallMins = Object.values(recallBySet).map(r => r.hnswMinRecall);
    const completeLists = recallRows.filter(r => r.complete).length;
    const loadSecondsTotal = Math.round((rowsSeconds + vectorsSeconds) * 100) / 100;
    const mb = (bytes: number) => Math.round((bytes / 2 ** 20) * 100) / 100;

    const results: CriterionResult[] = [
      criterion('R1', 'Chunking of both dumps (laptop)', `${chunkingSeconds} s`, `<= ${THRESHOLDS.R1_chunkingSeconds} s`, chunkingSeconds <= THRESHOLDS.R1_chunkingSeconds),
      criterion('R2', 'Load of the rows and vectors with the HNSW index in place', `${loadSecondsTotal} s`, `<= ${THRESHOLDS.R2_loadSeconds} s`, loadSecondsTotal <= THRESHOLDS.R2_loadSeconds),
      criterion('R3', 'Full HNSW rebuild (REINDEX) on the KVM8', `${reindexSeconds} s`, `<= ${THRESHOLDS.R3_hnswRebuildSeconds} s`, reindexSeconds <= THRESHOLDS.R3_hnswRebuildSeconds),
      options.dryRun
        ? criterion('R4', 'Embedding of the chunks and queries', `not run; estimate ${estimate.tokens} tokens, USD ${estimate.usd.toFixed(4)}, ${estimate.minutes.toFixed(1)} min`, `<= USD ${THRESHOLDS.R4_embeddingUsd} and <= ${THRESHOLDS.R4_embeddingMinutes} min`, null)
        : criterion('R4', 'Embedding of the chunks and queries', `USD ${(embeddingRecord.usd as number).toFixed(4)}, ${(embeddingSeconds / 60).toFixed(1)} min`, `<= USD ${THRESHOLDS.R4_embeddingUsd} and <= ${THRESHOLDS.R4_embeddingMinutes} min`, (embeddingRecord.usd as number) <= THRESHOLDS.R4_embeddingUsd && embeddingSeconds / 60 <= THRESHOLDS.R4_embeddingMinutes),
      criterion('B1', 'BM25 index build', `${buildSeconds} s`, `<= ${THRESHOLDS.B1_buildSeconds} s`, buildSeconds <= THRESHOLDS.B1_buildSeconds),
      criterion('B2', 'BM25 index file load', `${loadSeconds} s`, `<= ${THRESHOLDS.B2_loadSeconds} s`, loadSeconds <= THRESHOLDS.B2_loadSeconds),
      criterion('B3', 'BM25 index file size', `${mb(fileBytes)} MB`, `<= ${THRESHOLDS.B3_fileMegabytes} MB`, mb(fileBytes) <= THRESHOLDS.B3_fileMegabytes),
      criterion(
        'F1',
        'HNSW recall@30 against exact search, per filter set (HNSW path forced)',
        `mean ${Math.min(...recallMeans).toFixed(3)} (lowest set), min ${Math.min(...recallMins).toFixed(3)}; HNSW in ${explainedForced.filter(e => e.hnsw).length} of ${explainedForced.length} forced plans`,
        `mean >= ${THRESHOLDS.F1_meanRecall} per set, every list >= ${THRESHOLDS.F1_minRecall}, HNSW in every forced plan`,
        forcedAllHnsw && Math.min(...recallMeans) >= THRESHOLDS.F1_meanRecall && Math.min(...recallMins) >= THRESHOLDS.F1_minRecall
      ),
      criterion('F2', 'Filtered dense lists (planned and forced HNSW) as long as the exact lists', `${completeLists} of ${recallRows.length}`, 'all', completeLists === recallRows.length),
      criterion('F3', 'BM25 filtering in scoring equals filtering afterwards', `${bm25Agreement} of ${bm25Cases}`, 'all', bm25Agreement === bm25Cases),
      criterion('F4', 'BM25 file, vector table and Chunk rows hold the same chunks', consistent ? 'equal' : 'different', 'equal', consistent),
      criterion('L1', 'Dense query, server-side time, p95', `${serverMs.p95} ms`, `<= ${THRESHOLDS.L1_denseServerP95Ms} ms`, serverMs.p95 <= THRESHOLDS.L1_denseServerP95Ms),
      criterion('L2', 'BM25 search, p95 (laptop)', `${bm25Ms.p95} ms`, `<= ${THRESHOLDS.L2_bm25P95Ms} ms`, bm25Ms.p95 <= THRESHOLDS.L2_bm25P95Ms),
      criterion('D1', 'Reproducibility: chunk set and rankings of two runs', `chunk set ${chunkSetDeterministic ? 'equal' : 'different'}; identical BM25 ${identical('bm25')}, dense ${identical('dense')}, fused ${identical('fused')} of ${first.length}`, 'all identical', chunkSetDeterministic && identical('bm25') === first.length && identical('dense') === first.length && identical('fused') === first.length),
      restore
        ? criterion(
            'K1',
            'Backup and restore (pg_dump, pg_restore into a scratch database; BM25 file rebuilt from the rows)',
            `${(restore.dumpSeconds + restore.restoreSeconds).toFixed(1)} s; vectors ${restore.restoredVectorRows}/${restore.vectorRows}, checksum ${restore.vectorChecksumEqual ? 'equal' : 'different'}, HNSW ${restore.hnswIndexRestored ? 'restored' : 'missing'}; BM25 rebuild ${bm25RebuildEqual ? 'byte-identical' : 'different'}`,
            `<= ${THRESHOLDS.K1_backupRestoreSeconds} s, all equal`,
            restore.dumpSeconds + restore.restoreSeconds <= THRESHOLDS.K1_backupRestoreSeconds && restore.vectorChecksumEqual && restore.restoredVectorRows === restore.vectorRows && restore.restoredChunkRows === restore.chunkRows && restore.hnswIndexRestored && bm25RebuildEqual
          )
        : criterion('K1', 'Backup and restore', 'not run (--skip-backup)', 'all equal', null),
      criterion('S1', 'Simplicity: no migration, no new table, no new service; database within its memory limit', `migrations ${migrationsBefore} -> ${migrationsAfter}, tables ${tablesBefore} -> ${tablesAfter}${restore ? `, memory peak ${mb(restore.memoryPeakBytes)} of ${mb(restore.memoryLimitBytes)} MB` : ''}`, 'unchanged; peak below the limit', migrationsAfter === migrationsBefore && tablesAfter === tablesBefore && (!restore || restore.memoryPeakBytes < restore.memoryLimitBytes))
    ];

    Object.assign(record, {
      verdict: options.dryRun ? `dry run (not a decision): ${verdict(results)}` : verdict(results),
      configuration: {
        chunk: { name: chunkConfiguration.name, strategy: chunkConfiguration.strategy, size: chunkConfiguration.size, overlap: chunkConfiguration.overlap, tokeniser: chunkConfiguration.tokeniser },
        embedding: { name: embedding.name, model: embedding.model, provider: embedding.provider, dimensions: embedding.dimensions, passagePrefix: embedding.passagePrefix, queryPrefix: embedding.queryPrefix },
        retrieval: MVP_RETRIEVAL,
        hnsw: { m: 16, efConstruction: 64, efSearch: HNSW_EF_SEARCH, iterativeScan: 'strict_order' }
      },
      snapshot: { manifest: MANIFEST, dumps: DUMPS.map(d => d.path) },
      corpus: { documents: documents.length, chunks: chunks.length, passageTokens, queryTokens, queries: queries.length, filterSets: sets },
      estimate,
      embedding: { ...embeddingRecord, seconds: embeddingSeconds },
      timings: { chunkingSeconds, secondChunkingSeconds, rowsSeconds, vectorsSeconds, reindexSeconds, bm25: { buildSeconds, writeSeconds, loadSeconds, heapDeltaMb, fileBytes }, recallSeconds, explainSeconds },
      recall: recallBySet,
      plansUsingHnswBySet: hnswPlans,
      latency: { retrieveThroughTunnelMs: totalMs, bm25Ms, denseThroughTunnelMs: denseMs, denseServerMs: serverMs, denseServerForcedHnswMs: distribution(explainedForced.map(e => e.ms)), roundTripMs: distribution(rtt) },
      reproducibility: { chunkSetDeterministic, identicalBm25: identical('bm25'), identicalDense: identical('dense'), identicalFused: identical('fused'), requests: first.length },
      bm25RebuildEqual,
      sizes: { vectorTableBytes: Number(sizes.vectors), hnswIndexBytes: Number(sizes.hnsw), chunkTableBytes: Number(sizes.chunks) },
      restore,
      criteria: results,
      code: codeState(CODE_ROOT),
      machine: { laptop: machineInfo(), database: 'KVM8, rag-db (pgvector/pgvector:0.8.6-pg17), limit 2 CPUs and 4 GB, through the SSH tunnel' }
    });
  } finally {
    if (!options.keep) {
      try {
        const removed = await cleanup(db);
        if (removed > 0) log(`deleted the ${removed} test documents with their versions, chunks and vectors`);
      } catch (error) {
        log(`cleanup failed: ${(error as Error).message}; run again with --replace`);
      }
    }
    await db.$disconnect();
  }

  record.finishedAt = new Date().toISOString();
  const out = join(CODE_ROOT, 'docs', 'storage-test', `${startedAt.toISOString().slice(0, 10)}-${options.dryRun ? 'dry-run' : 'real-run'}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(record, null, 1) + '\n');
  for (const result of record.criteria as CriterionResult[]) log(`${result.id} ${result.outcome.padEnd(7)} ${result.title}: ${result.measured} (${result.threshold})`);
  log(`verdict: ${record.verdict as string}; record written to ${out}`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
