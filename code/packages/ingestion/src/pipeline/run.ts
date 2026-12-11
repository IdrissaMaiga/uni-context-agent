import { randomUUID } from 'node:crypto';
import { CHUNK_CONFIGURATIONS, RECORDS_CHUNK_CONFIGURATIONS, type Db, type IngestionStage, type IngestionTrigger } from '@rag/db';
import type { Embedder, OcrAdapter } from '@rag/models';
import { type Tokeniser } from '../chunking/index.ts';
import { chunkVersion, refreshChunkMetadata } from './chunk.ts';
import { embedChunks, embeddingCostUsd, sentenceEmbedder, type EmbedStageResult } from './embed.ts';
import type { Fetcher } from './fetch.ts';
import { buildIndex, type GenerationOrigin, type IndexResult, type PendingVersion } from './indexer.ts';
import { cliRunner, createRunningJob, finishJob, STAGES, type JobOutcome, type JobRow } from './jobs.ts';
import { readBlocks } from './files.ts';
import { applyDerivedMetadata, deriveMetadata } from './metadata.ts';
import type { GuideDeps } from './guide.ts';
import { parseVersion } from './parse.ts';
import { switchVersions, type SwitchResult } from './switch.ts';
import { isFrozenSnapshot, type ChunkConfigurationRow, type EmbeddingConfigurationRow } from './types.ts';

// The worker's run of a job (architecture.md, Sections 3.3, 5 and 10.2). A job's stage is the
// first stage to run; the worker runs it and every later stage for the job's scope: a document,
// a source, or the whole corpus. The whole-corpus build of one index build (chunk configuration,
// embedding configuration) is recorded as one IngestionJob row per stage and summarised with the
// counts, the tokens and the cost of the build.

// The sentence pass of the semantic chunker always uses this configuration (Section 5.4)
export const SENTENCE_EMBEDDING_CONFIGURATION = 'e5_large';

export interface PipelineDeps {
  filesDir: string;
  tokeniser: () => Promise<Tokeniser>;
  embedderFor: (embedding: EmbeddingConfigurationRow) => Embedder | Promise<Embedder>;
  ocr?: OcrAdapter | undefined;
  ocrModel?: { model: string; provider: string } | undefined;
  fetcher?: Fetcher | undefined;
  // The source guides of new current versions (Section 4.1); absent when no generator is configured
  guides?: GuideDeps | undefined;
  now?: () => Date;
}

export interface StageSummary {
  chunk?: { versions: number; chunks: number; tokens: number };
  embed?: EmbedStageResult;
  index?: IndexResult;
  switch?: SwitchResult;
  parse?: { versionId: string; parseStatus: string; blocks: number; warnings: string[] };
  metadata?: { changed: string[]; kept: string[] };
  refreshed?: number;
  fetch?: Record<string, unknown>;
}

export interface JobRunResult {
  outcome: JobOutcome;
  summary: StageSummary;
}

const stageIndex = (stage: IngestionStage) => STAGES.indexOf(stage);
const runs = (from: IngestionStage, stage: IngestionStage) => stageIndex(stage) >= stageIndex(from);

export interface BuildConfigurations {
  chunk: ChunkConfigurationRow;
  embedding: EmbeddingConfigurationRow;
}

// The configurations of a job: the ones it names, else the active ones
export async function configurationsFor(db: Db, job: { chunkConfigurationId?: string | null; embeddingConfigurationId?: string | null }): Promise<BuildConfigurations> {
  const active = await db.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true, embeddingConfigurationId: true } });
  const chunkId = job.chunkConfigurationId ?? active?.chunkConfigurationId;
  const embeddingId = job.embeddingConfigurationId ?? active?.embeddingConfigurationId;
  if (!chunkId || !embeddingId) throw new Error('no chunk or embedding configuration: the job names none and no active configuration exists');
  const [chunk, embedding] = await Promise.all([
    db.chunkConfiguration.findUniqueOrThrow({ where: { id: chunkId } }),
    db.embeddingConfiguration.findUniqueOrThrow({ where: { id: embeddingId } })
  ]);
  return { chunk, embedding };
}

async function sentenceEmbedderFor(db: Db, configuration: ChunkConfigurationRow, deps: PipelineDeps) {
  if (configuration.strategy !== 'semantic') return undefined;
  const e5 = await db.embeddingConfiguration.findUniqueOrThrow({ where: { name: SENTENCE_EMBEDDING_CONFIGURATION } });
  return sentenceEmbedder(await deps.embedderFor(e5));
}

export async function chunkStage(db: Db, versionIds: readonly string[], configuration: ChunkConfigurationRow, deps: PipelineDeps): Promise<NonNullable<StageSummary['chunk']>> {
  const tokeniser = await deps.tokeniser();
  const embedSentences = await sentenceEmbedderFor(db, configuration, deps);
  let chunks = 0;
  let tokens = 0;
  for (const versionId of versionIds) {
    const result = await chunkVersion(db, versionId, configuration, { filesDir: deps.filesDir, tokeniser, embedSentences });
    chunks += result.chunks;
    tokens += result.tokens;
  }
  return { versions: versionIds.length, chunks, tokens };
}

export async function embedStage(db: Db, configurations: BuildConfigurations, deps: PipelineDeps): Promise<EmbedStageResult> {
  return embedChunks(db, configurations.chunk.id, configurations.embedding, { embedder: await deps.embedderFor(configurations.embedding) });
}

export async function indexStage(
  db: Db,
  configuration: ChunkConfigurationRow,
  deps: PipelineDeps,
  pending: ReadonlyArray<PendingVersion>,
  options: { origin?: GenerationOrigin; rowsConfigurationId?: string } = {}
): Promise<IndexResult> {
  return buildIndex(db, configuration, { filesDir: deps.filesDir, pending, ...options });
}

export async function switchStage(db: Db, configurations: BuildConfigurations, index: IndexResult, pending: ReadonlyArray<PendingVersion>, deps: PipelineDeps, stagingConfigurationId?: string): Promise<SwitchResult> {
  return switchVersions(db, {
    chunkConfigurationId: configurations.chunk.id,
    embeddingConfiguration: configurations.embedding.name,
    generation: index.generation,
    versionIds: index.versionIds,
    pending,
    ...(stagingConfigurationId && { stagingConfigurationId }),
    ...(deps.now && { now: deps.now })
  });
}

// The version a document job works on (Section 5.7). A parse starts from the newest version; every
// later stage takes the newest version whose parse succeeded, so a failed or pending parse is never
// chunked, indexed or switched to. The version is pending while it is not the current one; the
// switch then promotes it only on a served document.
async function targetVersion(db: Db, documentId: string, stage: IngestionStage): Promise<{ versionId: string; pending: PendingVersion[] }> {
  const document = await db.document.findUniqueOrThrow({ where: { id: documentId }, select: { currentVersionId: true } });
  const newest = await db.documentVersion.findFirst({
    where: { documentId, ...(stage !== 'parse' && { parseStatus: 'parsed' as const }) },
    orderBy: { version: 'desc' },
    select: { id: true }
  });
  if (!newest) throw new Error(stage === 'parse' ? `document ${documentId} has no version` : `document ${documentId} has no parsed version`);
  return { versionId: newest.id, pending: newest.id === document.currentVersionId ? [] : [{ documentId, versionId: newest.id }] };
}

// The metadata of a freshly parsed version, derived from the blocks and the source defaults and
// applied to the fields the administrator has not locked (Sections 5.1 and 5.3). The frozen
// snapshot keeps the metadata it was registered with; an upload source of an administrator is
// derived like a fetched one, and the fields given at the upload are locked.
export async function deriveVersionMetadata(db: Db, versionId: string, filesDir: string): Promise<{ changed: string[]; kept: string[] } | null> {
  const version = await db.documentVersion.findUniqueOrThrow({ where: { id: versionId }, select: { documentId: true } });
  const document = await db.document.findUniqueOrThrow({ where: { id: version.documentId }, select: { sourceId: true } });
  const source = await db.source.findUniqueOrThrow({
    where: { id: document.sourceId },
    select: { name: true, kind: true, location: true, defaultDocumentType: true, defaultProgrammes: true, defaultLanguage: true, defaultValidity: true }
  });
  if (isFrozenSnapshot(source)) return null;
  return applyDerivedMetadata(db, version.documentId, deriveMetadata(readBlocks(filesDir, versionId), source));
}

// The current versions of the served documents, in registration order, optionally the first N
export async function currentVersionIds(db: Db, limit?: number): Promise<string[]> {
  const documents = await db.document.findMany({
    where: { status: { in: ['active', 'missing'] } },
    select: { id: true, currentVersionId: true },
    orderBy: [{ firstSeenAt: 'asc' }, { id: 'asc' }]
  });
  const ids = documents.flatMap(document => (document.currentVersionId ? [document.currentVersionId] : []));
  return limit === undefined ? ids : ids.slice(0, limit);
}

// Runs the stages from `from` to the switch over the given versions
async function runFrom(db: Db, from: IngestionStage, versionIds: readonly string[], pending: ReadonlyArray<PendingVersion>, configurations: BuildConfigurations, deps: PipelineDeps, summary: StageSummary): Promise<void> {
  if (from === 'parse') {
    for (const versionId of versionIds) {
      const parsed = await parseVersion(db, versionId, { filesDir: deps.filesDir, ocr: deps.ocr, ocrModel: deps.ocrModel });
      summary.parse = { versionId, parseStatus: parsed.parseStatus, blocks: parsed.blocks, warnings: parsed.warnings };
      if (parsed.parseStatus === 'failed') throw new Error(`parse of version ${versionId} failed: ${parsed.warnings.join('; ')}`);
      // An empty parse would become a current version without a chunk (0 chunks equal 0 vectors)
      if (parsed.blocks === 0) {
        await db.documentVersion.update({ where: { id: versionId }, data: { parseStatus: 'failed', parseWarnings: [...parsed.warnings, 'the parse produced no block'] } });
        throw new Error(`parse of version ${versionId} produced no block; the version is not served`);
      }
      const metadata = await deriveVersionMetadata(db, versionId, deps.filesDir);
      if (metadata) summary.metadata = metadata;
    }
  }
  if (runs(from, 'chunk')) summary.chunk = await chunkStage(db, versionIds, configurations.chunk, deps);
  if (runs(from, 'embed')) summary.embed = await embedStage(db, configurations, deps);
  if (runs(from, 'index')) {
    if (!runs(from, 'chunk')) {
      // A field an administrator returned to derivation is derived again at once from the version's
      // blocks, without waiting for a new version (Sections 5.1 and 5.3; audit gaps 4 and 11)
      if (from === 'index' && versionIds.length === 1 && pending.length <= 1) {
        const metadata = await deriveVersionMetadata(db, versionIds[0]!, deps.filesDir).catch(() => null);
        if (metadata) summary.metadata = metadata;
      }
      // A re-index copies the document's current metadata into its chunk rows first (Section 5.6)
      summary.refreshed = await refreshChunkMetadata(db, versionIds, configurations.chunk.id);
    }
    summary.index = await indexStage(db, configurations.chunk, deps, pending);
  }
  if (runs(from, 'switch')) {
    const index = summary.index ?? (await indexStage(db, configurations.chunk, deps, pending));
    summary.index = index;
    summary.switch = await switchStage(db, configurations, index, pending, deps);
  }
}

// A fetch of a source, then the stages from the parse to the switch when the content changed. A
// source disabled after the job was queued is skipped with the reason.
async function fetchAndBuild(db: Db, sourceId: string, configurations: BuildConfigurations, deps: PipelineDeps, summary: StageSummary): Promise<JobRunResult> {
  const source = await db.source.findUniqueOrThrow({ where: { id: sourceId }, select: { enabled: true } });
  if (!source.enabled) return { outcome: { status: 'skipped_unchanged', note: SOURCE_DISABLED_SKIPPED }, summary };
  if (!deps.fetcher) throw new Error('no fetcher is configured for this worker');
  const fetched = await deps.fetcher.fetchSource(db, sourceId);
  summary.fetch = { ...fetched };
  if (fetched.outcome === 'failed') return { outcome: { status: 'failed', error: fetched.error }, summary };
  if (fetched.outcome === 'unchanged' || fetched.outcome === 'not_found') return { outcome: { status: 'skipped_unchanged', documentsCount: fetched.documentId ? 1 : 0 }, summary };
  if (fetched.outcome === 'missing') return { outcome: { status: 'succeeded', documentsCount: 1 }, summary };
  // A listing check stores the new versions and queues their discovery job
  if (fetched.outcome === 'listing') {
    const changed = fetched.gained + fetched.changed + fetched.lost + fetched.restored > 0;
    return { outcome: { status: changed ? 'succeeded' : 'skipped_unchanged', documentsCount: fetched.links, ...(fetched.failed > 0 && { note: `${fetched.failed} linked document(s) could not be fetched` }) }, summary };
  }
  await runFrom(db, 'parse', [fetched.versionId], [{ documentId: fetched.documentId, versionId: fetched.versionId }], configurations, deps, summary);
  return { outcome: { status: 'succeeded', documentsCount: 1, chunksCount: summary.chunk?.chunks ?? 0 }, summary };
}

export const UNQUEUED_STAGE_REFUSED = 'the stage is not a pipeline stage and is never run from the queue';

export const SOURCE_DISABLED_SKIPPED = 'skipped: the source was disabled after the job was queued';

// A chunk job over a source or the whole corpus would delete and rewrite the chunk rows of the
// served versions in place, and their vectors with them, before the switch (Section 5.7). Until
// re-chunking writes into new versions and switches atomically, such a rebuild runs only through
// the worker's command line (`cli build`), and the worker refuses a queued one.
export const IN_PLACE_REBUILD_REFUSED =
  'a chunk job would rewrite the served chunks in place before the atomic switch (Section 5.7); a full rebuild runs through the worker command line: cli build --chunk <name> --embedding <name>';

// The worker never fetches, parses or embeds a document of the frozen snapshot again: its chunk rows
// and vectors are the evaluation's stage 1 builds (Section 10.1). An index job over it only builds a
// new index file from the rows as they are.
export const FROZEN_SNAPSHOT_REFUSED = 'the frozen snapshot of the evaluation is read-only: its documents are never fetched, parsed, chunked or embedded again by the worker';

async function frozenScope(db: Db, job: JobRow): Promise<boolean> {
  let sourceId = job.sourceId;
  if (job.documentId) sourceId = (await db.document.findUnique({ where: { id: job.documentId }, select: { sourceId: true } }))?.sourceId ?? sourceId;
  if (!sourceId) return false;
  const source = await db.source.findUnique({ where: { id: sourceId }, select: { kind: true, location: true } });
  return source !== null && isFrozenSnapshot(source);
}

// The discovery job of a listing (trigger discovery, Section 5.1): every new version the check
// stored is parsed; the ones that parsed go through chunk, embed and index to one switch, and a
// version that failed to parse stays unserved with its warnings, without stopping the others
async function parseSourceVersions(db: Db, sourceId: string, configurations: BuildConfigurations, deps: PipelineDeps, summary: StageSummary): Promise<JobRunResult> {
  const documents = await db.document.findMany({ where: { sourceId, status: { not: 'excluded' } }, select: { id: true } });
  const parsed: PendingVersion[] = [];
  const failures: string[] = [];
  for (const document of documents) {
    const newest = await db.documentVersion.findFirst({ where: { documentId: document.id }, orderBy: { version: 'desc' }, select: { id: true, parseStatus: true } });
    if (!newest || newest.parseStatus !== 'pending') continue;
    const result = await parseVersion(db, newest.id, { filesDir: deps.filesDir, ocr: deps.ocr, ocrModel: deps.ocrModel });
    if (result.parseStatus === 'failed' || result.blocks === 0) {
      if (result.parseStatus !== 'failed') await db.documentVersion.update({ where: { id: newest.id }, data: { parseStatus: 'failed', parseWarnings: [...result.warnings, 'the parse produced no block'] } });
      failures.push(`${newest.id}: ${result.warnings.join('; ') || 'no block'}`);
      continue;
    }
    await deriveVersionMetadata(db, newest.id, deps.filesDir);
    parsed.push({ documentId: document.id, versionId: newest.id });
  }
  summary.parse = { versionId: parsed.map(p => p.versionId).join(','), parseStatus: failures.length > 0 ? 'failed' : 'parsed', blocks: parsed.length, warnings: failures };
  if (parsed.length === 0) {
    if (failures.length > 0) return { outcome: { status: 'failed', error: `no version parsed: ${failures.join(' | ')}` }, summary };
    return { outcome: { status: 'skipped_unchanged', note: 'no new version waits for its parse' }, summary };
  }
  await runFrom(db, 'chunk', parsed.map(p => p.versionId), parsed, configurations, deps, summary);
  const note = failures.length > 0 ? `${failures.length} version(s) failed to parse: ${failures.join(' | ')}` : undefined;
  return { outcome: { status: 'succeeded', documentsCount: parsed.length, chunksCount: summary.chunk?.chunks ?? 0, ...(note && { note }) }, summary };
}

export async function runJob(db: Db, job: JobRow, deps: PipelineDeps): Promise<JobRunResult> {
  const summary: StageSummary = {};
  try {
    // A stage outside the pipeline (guide, discover) is never run from the queue: its rows are
    // written as running by the process that runs them, and stageIndex would read -1 for it
    if (!STAGES.includes(job.stage)) throw new Error(`${UNQUEUED_STAGE_REFUSED}: ${job.stage}`);
    if (job.stage === 'chunk') throw new Error(IN_PLACE_REBUILD_REFUSED);
    if ((job.documentId || job.sourceId) && ['fetch', 'parse', 'embed'].includes(job.stage) && (await frozenScope(db, job))) throw new Error(FROZEN_SNAPSHOT_REFUSED);
    const configurations = await configurationsFor(db, job);
    if (job.documentId) {
      // A document fetch fetches the document's source, which holds this one document (page and file sources)
      if (job.stage === 'fetch') {
        const document = await db.document.findUniqueOrThrow({ where: { id: job.documentId }, select: { sourceId: true } });
        return await fetchAndBuild(db, document.sourceId, configurations, deps, summary);
      }
      const target = await targetVersion(db, job.documentId, job.stage);
      await runFrom(db, job.stage, [target.versionId], target.pending, configurations, deps, summary);
      return { outcome: { status: 'succeeded', documentsCount: 1, chunksCount: summary.chunk?.chunks ?? summary.index?.chunks ?? 0 }, summary };
    }
    if (job.sourceId) {
      if (job.stage === 'fetch') return await fetchAndBuild(db, job.sourceId, configurations, deps, summary);
      if (job.stage === 'parse') return await parseSourceVersions(db, job.sourceId, configurations, deps, summary);
      // A later stage for a source applies to every served document of the source
      const documents = await db.document.findMany({ where: { sourceId: job.sourceId, status: { in: ['active', 'missing'] } }, select: { currentVersionId: true } });
      const versionIds = documents.flatMap(document => (document.currentVersionId ? [document.currentVersionId] : []));
      await runFrom(db, job.stage, versionIds, [], configurations, deps, summary);
      return { outcome: { status: 'succeeded', documentsCount: versionIds.length, chunksCount: summary.chunk?.chunks ?? summary.index?.chunks ?? 0 }, summary };
    }
    if (job.stage === 'fetch' || job.stage === 'parse') throw new Error(`a whole-corpus job cannot start at the ${job.stage} stage`);
    const versionIds = await currentVersionIds(db);
    await runFrom(db, job.stage, versionIds, [], configurations, deps, summary);
    return { outcome: { status: 'succeeded', documentsCount: versionIds.length, chunksCount: summary.chunk?.chunks ?? summary.index?.chunks ?? 0 }, summary };
  } catch (error) {
    return { outcome: { status: 'failed', error: (error as Error).message, chunksCount: summary.chunk?.chunks ?? 0 }, summary };
  }
}

export interface BuildOptions {
  chunk: string;
  embedding: string;
  // The dry run of Section 10.2: the first N documents only; such a build is not switched to
  limit?: number | undefined;
  trigger?: IngestionTrigger;
  requestedById?: string | null;
}

export interface BuildSummary {
  chunkConfiguration: string;
  embeddingConfiguration: string;
  documents: number;
  chunks: number;
  vectors: { missing: number; inserted: number; embedded: number; cached: number };
  tokens: number;
  costUsd: number | null;
  truncated: number;
  servedBy: string[];
  generation: number | null;
  switched: boolean;
  activeGeneration: number | null;
  seconds: number;
  jobs: Array<{ id: string; stage: IngestionStage; status: string }>;
}

// The chunk configurations of the evaluation (Section 10.2). A whole-corpus build of one of them
// keeps the behaviour of the stage 1 builds: the chunk rows of the served versions are cut again in
// place, so the evaluation's rows and the files it recorded are made the way they always were. Any
// other configuration is built under a staging configuration and switched atomically (Section 5.7).
export const EVALUATION_CHUNK_CONFIGURATIONS: readonly string[] = [...CHUNK_CONFIGURATIONS, ...RECORDS_CHUNK_CONFIGURATIONS].map(configuration => configuration.name);
export const isEvaluationConfiguration = (name: string) => EVALUATION_CHUNK_CONFIGURATIONS.includes(name);

// Runs one stage as its own job row: written as running under the command line's runner (never
// queued, so the worker cannot claim it as well), then finished with its outcome
async function recordedStage<T>(db: Db, stage: IngestionStage, options: BuildOptions, configurations: BuildConfigurations, jobs: BuildSummary['jobs'], now: () => Date, run: () => Promise<T>): Promise<T> {
  const job = await createRunningJob(
    db,
    {
      stage,
      trigger: options.trigger ?? 'administrator',
      requestedById: options.requestedById ?? null,
      chunkConfigurationId: configurations.chunk.id,
      embeddingConfigurationId: configurations.embedding.id
    },
    cliRunner(),
    now
  );
  try {
    const result = await run();
    const counts = result as { documents?: number; chunks?: number; versions?: number; inserted?: number };
    await finishJob(db, job.id, { status: 'succeeded', documentsCount: counts.documents ?? counts.versions ?? 0, chunksCount: counts.chunks ?? counts.inserted ?? 0 }, now);
    jobs.push({ id: job.id, stage, status: 'succeeded' });
    return result;
  } catch (error) {
    await finishJob(db, job.id, { status: 'failed', error: (error as Error).message }, now);
    jobs.push({ id: job.id, stage, status: 'failed' });
    throw error;
  }
}

export async function runCorpusBuild(db: Db, options: BuildOptions, deps: PipelineDeps): Promise<BuildSummary> {
  const now = deps.now ?? (() => new Date());
  const started = performance.now();
  const [chunk, embedding] = await Promise.all([
    db.chunkConfiguration.findUniqueOrThrow({ where: { name: options.chunk } }),
    db.embeddingConfiguration.findUniqueOrThrow({ where: { name: options.embedding } })
  ]);
  const configurations: BuildConfigurations = { chunk, embedding };
  const jobs: BuildSummary['jobs'] = [];
  const versionIds = await currentVersionIds(db, options.limit);

  // A configuration that is not an evaluation build is cut into staging rows while the old ones serve
  const staged = !isEvaluationConfiguration(chunk.name) && options.limit === undefined;
  const staging = staged
    ? await db.chunkConfiguration.create({ data: { name: `${chunk.name}.staging-${randomUUID().slice(0, 8)}`, strategy: chunk.strategy, size: chunk.size, overlap: chunk.overlap, tokeniser: chunk.tokeniser } })
    : null;
  const rows: ChunkConfigurationRow = staging ? { ...chunk, id: staging.id } : chunk;
  let chunked: Awaited<ReturnType<typeof chunkStage>>;
  let embedded: EmbedStageResult;
  let index: IndexResult;
  let switched: SwitchResult | null = null;
  try {
    chunked = await recordedStage(db, 'chunk', options, configurations, jobs, now, () => chunkStage(db, versionIds, rows, deps));
    embedded = await recordedStage(db, 'embed', options, configurations, jobs, now, () => embedStage(db, { chunk: rows, embedding }, deps));
    index = await recordedStage(db, 'index', options, configurations, jobs, now, () => indexStage(db, chunk, deps, [], { origin: 'build', ...(staging && { rowsConfigurationId: staging.id }) }));
    if (options.limit === undefined) {
      switched = await recordedStage(db, 'switch', options, configurations, jobs, now, () => switchStage(db, configurations, index, [], deps, staging?.id));
    }
  } catch (error) {
    // A failed staged build leaves the served rows as they were; its own rows and vectors go
    if (staging) {
      await db.chunk.deleteMany({ where: { chunkConfigurationId: staging.id } });
      await db.chunkConfiguration.deleteMany({ where: { id: staging.id } });
    }
    throw error;
  }

  return {
    chunkConfiguration: chunk.name,
    embeddingConfiguration: embedding.name,
    documents: versionIds.length,
    chunks: chunked.chunks,
    vectors: { missing: embedded.missing, inserted: embedded.inserted, embedded: embedded.embedded, cached: embedded.cached },
    tokens: embedded.tokens,
    costUsd: embeddingCostUsd(embedded.tokens, embedding.name),
    truncated: embedded.truncated.length,
    servedBy: embedded.servedBy,
    generation: index.generation,
    switched: switched !== null,
    activeGeneration: switched?.activeGeneration ?? null,
    seconds: Math.round((performance.now() - started) / 10) / 100,
    jobs
  };
}

export interface VectorBuildSummary {
  chunkConfiguration: string;
  embeddingConfiguration: string;
  chunks: number;
  vectors: BuildSummary['vectors'];
  tokens: number;
  costUsd: number | null;
  truncated: number;
  servedBy: string[];
  seconds: number;
  jobs: BuildSummary['jobs'];
}

// The vectors of another embedding configuration over the chunk rows a build has already made
// (the Stage 2 and Stage 3 builds of Section 10.2, which compare the embedding models on one chunk
// set): the embed stage alone, recorded as one job row. A whole-corpus build would cut the chunks
// again, and the cascade of the vector tables would delete the vectors of the first model with the
// old chunk rows; here nothing is re-chunked, re-indexed or switched, so the chunk ids, the vectors
// of the other embedding configurations and the served BM25 generation stay as they are.
export async function runVectorBuild(db: Db, options: Omit<BuildOptions, 'limit'>, deps: PipelineDeps): Promise<VectorBuildSummary> {
  const now = deps.now ?? (() => new Date());
  const started = performance.now();
  const [chunk, embedding] = await Promise.all([
    db.chunkConfiguration.findUniqueOrThrow({ where: { name: options.chunk } }),
    db.embeddingConfiguration.findUniqueOrThrow({ where: { name: options.embedding } })
  ]);
  const chunks = await db.chunk.count({ where: { chunkConfigurationId: chunk.id } });
  if (chunks === 0) throw new Error(`no chunks exist for ${chunk.name}: run a build of that chunk configuration first`);
  const configurations: BuildConfigurations = { chunk, embedding };
  const jobs: BuildSummary['jobs'] = [];
  const embedded = await recordedStage(db, 'embed', options, configurations, jobs, now, () => embedStage(db, configurations, deps));
  return {
    chunkConfiguration: chunk.name,
    embeddingConfiguration: embedding.name,
    chunks,
    vectors: { missing: embedded.missing, inserted: embedded.inserted, embedded: embedded.embedded, cached: embedded.cached },
    tokens: embedded.tokens,
    costUsd: embeddingCostUsd(embedded.tokens, embedding.name),
    truncated: embedded.truncated.length,
    servedBy: embedded.servedBy,
    seconds: Math.round((performance.now() - started) / 10) / 100,
    jobs
  };
}
