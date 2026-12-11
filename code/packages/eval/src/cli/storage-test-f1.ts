// The follow-up of criterion F1 of the storage acceptance test (docs/storage-test.md, sections 4 and
// 8). The real run of Mon 19 Oct failed the per-list floor of F1 on the forced HNSW path. The decision
// rule says that Qdrant is then tried on that criterion only, and the result recorded beside the
// first; this script does that, and adds two labelled extras that the rule does not name: the same
// pgvector measurement at higher ef_search values, and the similarity loss of every approximate list
// (how far the 30th returned neighbour sits below the 30th exact one), which says whether a missed
// id was replaced by an equally close one. The vectors are read from the vector table that the build
// of structure-512-64 with e5_large wrote, so both stores search the same vectors; the queries are
// cut from the chunk bodies with the seeded generator as in the main test.
// Usage: pnpm --filter @rag/eval storage-test-f1 [--ef 100,200,400] [--qdrant http://127.0.0.1:6333] [--queries 50]

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, denseSearchSql, HNSW_EF_SEARCH, MVP_ACTIVE_CONFIGURATION, vectorTableName, type Db } from '@rag/db';
import { SNAPSHOT_PROGRAMME } from '@rag/ingestion';
import { createEmbedderFromSettings, openFileVectorCache, VECTOR_CACHE_DIR } from '@rag/models';
import { MVP_RETRIEVAL } from '@rag/retrieval';
import { readProjectEnv, type DocumentType, type Language, type RetrievalFilters } from '@rag/shared';
import { codeState, machineInfo } from '../manifest.ts';
import { distribution, filterSets, recallAgainst, sampleQueries, TEST_SEED, THRESHOLDS, type NamedFilters, type TestQuery } from '../storage/measures.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CHUNK_CONFIGURATION = MVP_ACTIVE_CONFIGURATION.chunkConfiguration;
const EMBEDDING_CONFIGURATION = MVP_ACTIVE_CONFIGURATION.embeddingConfiguration;
const QDRANT_COLLECTION = 'storage_test_f1';
const N = MVP_RETRIEVAL.candidates;

interface Options {
  ef: number[];
  qdrant: string | null;
  queries: number;
}

function parseArgs(argv: readonly string[]): Options {
  const value = (name: string) => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const ef = (value('--ef') ?? '100,200,400').split(',').map(Number);
  if (ef.some(x => !Number.isInteger(x) || x < 1)) throw new Error('--ef takes positive integers separated by commas');
  const queries = Number(value('--queries') ?? 50);
  if (!Number.isInteger(queries) || queries < 1) throw new Error('--queries takes a positive integer');
  return { ef, qdrant: value('--qdrant') ?? null, queries };
}

const log = (message: string) => console.error(`[storage-test-f1] ${message}`);
const seconds = (start: number) => Math.round((performance.now() - start) / 10) / 100;

interface Row {
  id: string;
  text: string;
  language: Language;
  programmes: string[];
  documentType: DocumentType;
  validFrom: string | null;
  validTo: string | null;
  title: string;
  chunkIndex: number;
}

type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

async function applySettings(tx: Tx, settings: Readonly<Record<string, string>>): Promise<void> {
  const names = Object.keys(settings);
  const calls = names.map((_, i) => `set_config($${2 * i + 1}, $${2 * i + 2}, true)`).join(', ');
  await tx.$queryRawUnsafe(`SELECT ${calls}`, ...names.flatMap(name => [name, settings[name]!]));
}

interface Hit {
  chunkId: string;
  similarity: number;
}

async function denseHits(db: Db, options: Parameters<typeof denseSearchSql>[0], settings: Readonly<Record<string, string>>): Promise<Hit[]> {
  const { sql, params } = denseSearchSql(options);
  return db.$transaction(async tx => {
    await applySettings(tx, settings);
    const rows = await tx.$queryRawUnsafe<Array<{ chunkId: string; similarity: number | string }>>(sql, ...params);
    return rows.map(row => ({ chunkId: row.chunkId, similarity: Number(row.similarity) }));
  });
}

async function usesHnsw(db: Db, options: Parameters<typeof denseSearchSql>[0], settings: Readonly<Record<string, string>>): Promise<boolean> {
  const { sql, params } = denseSearchSql(options);
  return db.$transaction(async tx => {
    await applySettings(tx, settings);
    const rows = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(`EXPLAIN (FORMAT JSON) ${sql}`, ...params);
    return JSON.stringify(rows).includes('_embedding_hnsw');
  });
}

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

interface ListResult {
  set: string;
  recall: number;
  // Similarity of the last exact neighbour minus that of the last approximate one; 0 when the
  // approximate list is as close as the exact one, whatever its ids
  similarityLoss: number;
  eligible: number;
  complete: boolean;
}

function listResult(set: string, approximate: readonly Hit[], exact: readonly Hit[]): ListResult {
  const lastExact = exact.at(-1)?.similarity ?? 0;
  const lastApproximate = approximate.at(-1)?.similarity ?? 0;
  return {
    set,
    recall: recallAgainst(approximate.map(h => h.chunkId), exact.map(h => h.chunkId)),
    similarityLoss: exact.length === 0 ? 0 : Math.max(0, Math.round((lastExact - lastApproximate) * 1e6) / 1e6),
    eligible: exact.length,
    complete: approximate.length === exact.length
  };
}

function summarise(results: readonly ListResult[], sets: readonly NamedFilters[]) {
  const bySet = Object.fromEntries(
    sets.map(set => {
      const rows = results.filter(r => r.set === set.name);
      return [
        set.name,
        {
          lists: rows.length,
          meanRecall: distribution(rows.map(r => r.recall)).mean,
          minRecall: Math.min(...rows.map(r => r.recall)),
          listsBelowFloor: rows.filter(r => r.recall < THRESHOLDS.F1_minRecall).length,
          complete: rows.filter(r => r.complete).length,
          similarityLoss: distribution(rows.map(r => r.similarityLoss)),
          meanEligible: distribution(rows.map(r => Math.min(r.eligible, N))).mean
        }
      ];
    })
  );
  const means = Object.values(bySet).map(s => s.meanRecall);
  const mins = Object.values(bySet).map(s => s.minRecall);
  return {
    bySet,
    lowestSetMean: Math.min(...means),
    lowestList: Math.min(...mins),
    listsBelowFloor: results.filter(r => r.recall < THRESHOLDS.F1_minRecall).length,
    maxSimilarityLoss: Math.max(...results.map(r => r.similarityLoss)),
    passes: Math.min(...means) >= THRESHOLDS.F1_meanRecall && Math.min(...mins) >= THRESHOLDS.F1_minRecall
  };
}

// Qdrant over its REST API (no client library): the filters of the test expressed as payload conditions
const dayOf = (iso: string | null) => (iso ? Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000) : null);

function qdrantFilter(filters: RetrievalFilters): Record<string, unknown> {
  const must: unknown[] = [];
  if (filters.language) must.push({ key: 'language', match: { value: filters.language } });
  if (filters.documentTypes) must.push({ key: 'documentType', match: { any: filters.documentTypes } });
  // A chunk whose document names no programme applies to every programme
  if (filters.programme) must.push({ should: [{ is_empty: { key: 'programmes' } }, { key: 'programmes', match: { value: filters.programme } }] });
  if (filters.date) {
    const day = dayOf(filters.date)!;
    must.push({ should: [{ is_empty: { key: 'validFromDay' } }, { key: 'validFromDay', range: { lte: day } }] });
    must.push({ should: [{ is_empty: { key: 'validToDay' } }, { key: 'validToDay', range: { gte: day } }] });
  }
  return { must };
}

async function qdrant(base: string, method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const json = (await response.json()) as { status?: unknown; result?: unknown };
  if (!response.ok) throw new Error(`Qdrant ${method} ${path} answered ${response.status}: ${JSON.stringify(json.status)}`);
  return json.result;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const env = readProjectEnv();
  const startedAt = new Date();
  const db = createDb();
  const record: Record<string, unknown> = { startedAt: startedAt.toISOString(), chunkConfiguration: CHUNK_CONFIGURATION, embeddingConfiguration: EMBEDDING_CONFIGURATION, n: N };
  try {
    const chunkConfiguration = await db.chunkConfiguration.findUniqueOrThrow({ where: { name: CHUNK_CONFIGURATION } });
    const embedding = await db.embeddingConfiguration.findUniqueOrThrow({ where: { name: EMBEDDING_CONFIGURATION } });
    const table = vectorTableName(EMBEDDING_CONFIGURATION);

    // The chunks of the current versions of served documents, in document and chunk order
    const rows = await db.$queryRawUnsafe<Row[]>(
      `SELECT c."id", c."text", c."language", c."programmes", c."documentType", to_char(c."validFrom", 'YYYY-MM-DD') AS "validFrom", to_char(c."validTo", 'YYYY-MM-DD') AS "validTo", d."title", c."chunkIndex"
       FROM "Chunk" c JOIN "DocumentVersion" v ON v."id" = c."documentVersionId" JOIN "Document" d ON d."id" = v."documentId"
       WHERE c."chunkConfigurationId" = $1::uuid AND d."currentVersionId" = v."id" AND d."status" IN ('active', 'missing')
       ORDER BY d."title", c."chunkIndex"`,
      chunkConfiguration.id
    );
    if (rows.length === 0) throw new Error(`no chunks of ${CHUNK_CONFIGURATION} in the database: run the build first`);
    const vectors = await db.$queryRawUnsafe<Array<{ id: string; vector: string }>>(
      `SELECT e."chunk_id"::text AS id, e."embedding"::text AS vector FROM "${table}" e JOIN "Chunk" c ON c."id" = e."chunk_id" WHERE c."chunkConfigurationId" = $1::uuid`,
      chunkConfiguration.id
    );
    const vectorOf = new Map(vectors.map(v => [v.id, JSON.parse(v.vector) as number[]]));
    if (rows.some(row => !vectorOf.has(row.id))) throw new Error(`some chunks of ${CHUNK_CONFIGURATION} have no vector in ${table}`);
    log(`${rows.length} chunks with vectors`);

    const queries: TestQuery[] = sampleQueries(rows, options.queries);
    const embedder = createEmbedderFromSettings(
      { name: embedding.name, model: embedding.model, endpoint: embedding.endpoint, provider: embedding.provider, dimensions: embedding.dimensions, passagePrefix: embedding.passagePrefix, queryPrefix: embedding.queryPrefix, maxInputTokens: embedding.maxInputTokens },
      { apiKey: env.OPENROUTER_API_KEY, cache: openFileVectorCache(join(VECTOR_CACHE_DIR, `${embedding.name}.jsonl`)) }
    );
    const asked = await embedder.embed(queries.map(q => q.text), 'query');
    const queryVector = new Map(queries.map((q, i) => [q.id, asked.vectors[i]!]));
    log(`${queries.length} queries embedded (${asked.cached} from the cache, ${asked.embedded} through ${asked.servedBy.join(', ') || 'nothing'})`);
    record.queries = { count: queries.length, seed: TEST_SEED, cached: asked.cached, embedded: asked.embedded, tokens: asked.tokens };

    const sets = filterSets(SNAPSHOT_PROGRAMME);
    const cases = queries.flatMap(query => sets.flatMap(set => (['hu', 'en'] as const).map(language => ({ query, set, language }))));
    const searchOptions = (query: TestQuery, filters: RetrievalFilters) => ({
      embeddingConfiguration: EMBEDDING_CONFIGURATION,
      dimensions: embedding.dimensions,
      chunkConfigurationId: chunkConfiguration.id,
      vector: queryVector.get(query.id)!,
      n: N,
      filters
    });
    const EXACT = { enable_indexscan: 'off', enable_bitmapscan: 'off' } as const;

    // The exact lists once
    let t = performance.now();
    const exact = await pool(cases, 4, ({ query, set, language }) => denseHits(db, searchOptions(query, { ...set.filters, language }), EXACT));
    log(`exact lists in ${seconds(t)} s`);

    // pgvector, HNSW path forced, at each ef_search
    const pgvector: Record<string, unknown> = {};
    for (const ef of options.ef) {
      const forced = { 'hnsw.ef_search': String(ef), 'hnsw.iterative_scan': 'strict_order', enable_seqscan: 'off', enable_sort: 'off' } as const;
      const first = cases[0]!;
      const hnsw = await usesHnsw(db, searchOptions(first.query, { ...first.set.filters, language: first.language }), forced);
      t = performance.now();
      const lists = await pool(cases, 4, async ({ query, set, language }, ) => denseHits(db, searchOptions(query, { ...set.filters, language }), forced));
      const results = lists.map((list, i) => listResult(cases[i]!.set.name, list, exact[i]!));
      const summary = summarise(results, sets);
      pgvector[`ef_${ef}`] = { efSearch: ef, planUsesHnsw: hnsw, seconds: seconds(t), ...summary, criterion: ef === HNSW_EF_SEARCH ? 'F1 as written' : 'extra, not the criterion' };
      log(`pgvector ef_search ${ef}: lowest set mean ${summary.lowestSetMean.toFixed(3)}, lowest list ${summary.lowestList.toFixed(3)}, ${summary.listsBelowFloor} of ${results.length} lists below ${THRESHOLDS.F1_minRecall}, max similarity loss ${summary.maxSimilarityLoss}`);
    }
    record.pgvector = pgvector;

    // Qdrant on the same vectors, HNSW forced at the same M and ef_construction, ef 100
    if (options.qdrant) {
      const base = options.qdrant.replace(/\/$/u, '');
      const info = (await (await fetch(`${base}/`)).json()) as { version?: string };
      await qdrant(base, 'DELETE', `/collections/${QDRANT_COLLECTION}`).catch(() => undefined);
      await qdrant(base, 'PUT', `/collections/${QDRANT_COLLECTION}`, {
        vectors: { size: embedding.dimensions, distance: 'Cosine' },
        // The same graph parameters as the pgvector index; the thresholds of 10 KB (the smallest
        // Qdrant accepts, about two vectors of this size) make it build and use the HNSW graph for a
        // collection this small, where it would otherwise scan exactly, as the planner of PostgreSQL does
        hnsw_config: { m: 16, ef_construct: 64, full_scan_threshold: 10 },
        optimizers_config: { indexing_threshold: 10 }
      });
      for (const [field, schema] of [['language', 'keyword'], ['documentType', 'keyword'], ['programmes', 'keyword'], ['validFromDay', 'integer'], ['validToDay', 'integer']] as const) {
        await qdrant(base, 'PUT', `/collections/${QDRANT_COLLECTION}/index`, { field_name: field, field_schema: schema });
      }
      t = performance.now();
      for (let i = 0; i < rows.length; i += 100) {
        const batch = rows.slice(i, i + 100);
        await qdrant(base, 'PUT', `/collections/${QDRANT_COLLECTION}/points?wait=true`, {
          points: batch.map(row => ({
            id: row.id,
            vector: vectorOf.get(row.id)!,
            payload: { language: row.language, documentType: row.documentType, programmes: row.programmes, validFromDay: dayOf(row.validFrom), validToDay: dayOf(row.validTo) }
          }))
        });
      }
      const loadSeconds = seconds(t);
      // Wait for the optimiser to index every vector
      let indexed = 0;
      let status = '';
      for (let i = 0; i < 120; i++) {
        const collection = (await qdrant(base, 'GET', `/collections/${QDRANT_COLLECTION}`)) as { status: string; indexed_vectors_count: number; points_count: number };
        indexed = collection.indexed_vectors_count;
        status = collection.status;
        if (status === 'green' && indexed >= rows.length) break;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      log(`Qdrant ${info.version ?? '?'}: ${rows.length} points loaded in ${loadSeconds} s, ${indexed} indexed, status ${status}`);
      const search = async (query: TestQuery, filters: RetrievalFilters, exactSearch: boolean): Promise<Hit[]> => {
        const result = (await qdrant(base, 'POST', `/collections/${QDRANT_COLLECTION}/points/query`, {
          query: queryVector.get(query.id)!,
          filter: qdrantFilter(filters),
          limit: N,
          params: exactSearch ? { exact: true } : { hnsw_ef: HNSW_EF_SEARCH, exact: false }
        })) as { points: Array<{ id: string; score: number }> };
        return result.points.map(point => ({ chunkId: point.id, similarity: point.score }));
      };
      t = performance.now();
      const qdrantExact = await pool(cases, 4, ({ query, set, language }) => search(query, { ...set.filters, language }, true));
      const qdrantHnsw = await pool(cases, 4, ({ query, set, language }) => search(query, { ...set.filters, language }, false));
      const searchSeconds = seconds(t);
      // The filters agree with pgvector's when the exact lists of both stores hold the same ids
      const filtersAgree = qdrantExact.filter((list, i) => {
        const a = list.map(h => h.chunkId).sort();
        const b = exact[i]!.map(h => h.chunkId).sort();
        return a.length === b.length && a.every((id, j) => id === b[j]);
      }).length;
      const results = qdrantHnsw.map((list, i) => listResult(cases[i]!.set.name, list, qdrantExact[i]!));
      const summary = summarise(results, sets);
      record.qdrant = { version: info.version ?? null, indexed, status, loadSeconds, searchSeconds, hnsw: { m: 16, efConstruct: 64, hnswEf: HNSW_EF_SEARCH, fullScanThresholdKb: 10, indexingThresholdKb: 10 }, exactListsEqualToPgvector: `${filtersAgree} of ${cases.length}`, ...summary, criterion: 'F1 as written, on Qdrant' };
      log(`Qdrant hnsw_ef ${HNSW_EF_SEARCH}: lowest set mean ${summary.lowestSetMean.toFixed(3)}, lowest list ${summary.lowestList.toFixed(3)}, ${summary.listsBelowFloor} of ${results.length} lists below ${THRESHOLDS.F1_minRecall}, max similarity loss ${summary.maxSimilarityLoss}; exact lists equal to pgvector's in ${filtersAgree} of ${cases.length}`);
      await qdrant(base, 'DELETE', `/collections/${QDRANT_COLLECTION}`);
    }
  } finally {
    await db.$disconnect();
  }
  record.finishedAt = new Date().toISOString();
  record.code = codeState(CODE_ROOT);
  record.machine = { laptop: machineInfo(), database: 'KVM8, rag-db (pgvector/pgvector:0.8.6-pg17), through the SSH tunnel', qdrant: options.qdrant ? 'KVM8, throwaway container rag-qdrant-test (1 CPU, 2 GB), through the SSH tunnel' : null };
  const out = join(CODE_ROOT, 'docs', 'storage-test', `${startedAt.toISOString().slice(0, 10)}-f1-check.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(record, null, 1) + '\n');
  log(`record written to ${out}`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
