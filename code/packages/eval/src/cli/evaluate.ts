// The evaluation command (architecture.md, Section 10): retrieval runs over the stored index builds.
// Usage: pnpm --filter @rag/eval evaluate <subcommand> [options]; the subcommands and their options
// are listed in evaluate-args.ts (USAGE).
//
// run     resolves the questions of a JSON Lines file against the frozen block dumps, builds the
//         production retrieval dependencies of one index build exactly as the chat does
//         (apps/web/lib/chat/retrieval.ts: the BM25 file of the configuration's current generation,
//         the embedder and dense search of the embedding configuration, the reranker only with
//         --rerank, the context assembled with the chat's language rule), runs the harness with the
//         evidence gate off and the snapshot date as the date of every question, writes the
//         EvaluationRun row with its EvaluationResult rows, and writes the run files (manifest,
//         results, summary) into docs/runs/<stage>/<name>.
// sweep   the k sweep of Section 10.1: hybrid retrieval over the stage 1 chunk configurations for
//         each k, the mean Recall@budget across them, the highest mean wins and ties go to 10; the
//         runs are recorded under the stage "k-sweep" and the table goes to docs/runs/k-sweep/<date>/.
// compare the decision rule of Section 10.3 over the results of named run directories: the
//         paired cluster bootstrap-t interval against the leader, the sign test, and the selection by the
//         simplicity order, the latency of the dedicated session and id; writes comparison.md,
//         .csv and .json. It refuses runs that differ in the question file, split, snapshot, N,
//         context budget, context language rule, k or code tag, runs of another split than
//         evaluation, and runs from a working tree with uncommitted changes, unless a flag admits
//         the last two. --stratum restricts the rule to the questions of one stratum.
// merge          one configuration on all questions: its development run and its evaluation run
//                joined into one run record (merge.ts), which compare then reads.
// calibrate      the evidence threshold of a development run (evaluation method, section 6).
// latency        the dedicated latency session over the configurations of named runs (section 5).
// refusal-check  the gate decision of an evaluation run at the frozen threshold (section 6).
// builds         the size of every index build, read-only (section 4).
// describe       the descriptive measures of the corpus and the question set (chapter 8.3.1).
// tool-choice    the tool choice of the personal-form questions (Section 10.3).
//
// run --cross-lingual en|both sends the questions of that language through the chat's
//         cross-lingual query (the translation by the generator, both queries retrieved and fused);
//         a failed or empty translation is retried and fails the run when it still fails; the
//         manifest records the setting and the endpoints that served the translations, and compare
//         admits runs that differ in it only with --translation-contrast, when they differ in
//         nothing else.
//
// Every run records the language stratum of each answerable question and the language of its hits
// (the context list and the first five ranked chunks), from the languages of the registered
// document versions of the marked units, and the branch times of each question's own retrieval.
//
// run and sweep use N = 30 and a context budget of 3,000 tokens (runs.ts, EVAL_*), refuse a
// question file whose evaluation split has an unlocated unit, refuse a frozen document the dense
// search cannot read, refuse an index build whose BM25 file, chunk table and vector table do not
// hold the same chunks of the frozen corpus, and fail a reranked run whose reranker still fails
// after its retries.
//
// FILES_DIR names the data volume with the BM25 index files, DATABASE_URL the database (through
// the tunnel on the laptop), and OPENROUTER_API_KEY serves the query embeddings (code/.env).

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHUNK_CONFIGURATIONS, createDenseSearcher, createDb, loadChunkTexts, loadContextChunks, Prisma, vectorTableName, type Db } from '@rag/db';
import { bm25Directory, embeddingCostUsd, loadTokeniser } from '@rag/ingestion';
import { backendOfEndpoint, createEmbedderFromSettings, createGenerator, createRerankAdapter, type RerankAdapter } from '@rag/models';
import { createServedQueryTranslator } from '@rag/generation';
import { indexFileName, listGenerations, readIndexFile, type EvidenceThresholds, type RetrievalConfiguration, type RetrievalDependencies } from '@rag/retrieval';
import { isGeneratorConfigured, loadGeneratorConfig, readProjectEnv } from '@rag/shared';
import { measureBuilds, type BuildStore } from '../builds.ts';
import { calibrate, calibrationMarkdown, refusalCheck, refusalCheckMarkdown, runGateScale, thresholdTarget } from '../calibration.ts';
import { describeSet, descriptionMarkdown, type ChunkSpan } from '../describe.ts';
import {
  CHAT_LANGUAGE_PREFERENCE,
  gapIsBlankIn,
  retrievalSystem,
  runEvaluation,
  summarise,
  type EvaluationTranslator,
  type QuestionResult,
  type RerankRetry,
  type RunSummary,
  type SystemUnderTest,
  type TranslationRetry
} from '../harness.ts';
import { LATENCY_QUESTIONS, latencyCallsCsv, latencyMarkdown, latencyMedians, latencyQueries, latencyReport, latencySchedule, type LatencyCall } from '../latency.ts';
import { codeState, machineInfo, type CodeState, type CrossLingualSetting, type MachineInfo } from '../manifest.ts';
import { mergeRuns } from '../merge.ts';
import { loadQuestionSet, resolveQuestion, type ResolvedQuestion } from '../questions.ts';
import { comparisonCsv, comparisonJson, comparisonMarkdown, comparisonSample, writeRunFiles } from '../report.ts';
import {
  checkBuild,
  checkChecksum,
  checkComparable,
  chooseK,
  DESCRIPTIVE_BELOW,
  evaluationManifest,
  filterStratum,
  frozenVersionIds,
  parseLatencyFile,
  EVAL_CANDIDATES,
  EVAL_CONTEXT_BUDGET,
  resolveSplit,
  runDirectory,
  runName,
  runSummaryLine,
  scoresFromRuns,
  simplicityCandidates,
  SWEEP_STAGE,
  sweepMarkdown,
  sweepTable,
  tagCommit,
  type ComparisonRecord,
  type EvaluationManifest,
  type RelocatedUnit,
  type RunSummaryWithUsage,
  type Split,
  type SweepCell,
  type UnlocatedUnit
} from '../runs.ts';
import { loadSnapshotDocuments, loadSnapshotTexts, type SnapshotTexts } from '../snapshot-texts.ts';
import { BOOTSTRAP_RESAMPLES, compareWithLeader, INTERVAL_METHOD, selectConfiguration } from '../stats.ts';
import { parseToolTraces, scoreToolChoice, toolChoiceMarkdown } from '../tool-choice.ts';
import {
  parseEvaluateArgs,
  type BuildsOptions,
  type CalibrateOptions,
  type CompareOptions,
  type CrossLingualMode,
  type DescribeOptions,
  type LatencyOptions,
  type MergeOptions,
  type RefusalCheckOptions,
  type RunOptions,
  type SweepOptions,
  type ToolChoiceOptions
} from './evaluate-args.ts';

// The BM25 generation of the five stage 1 builds of Mon 19 Oct 2026, which every evaluation run reads
export const EVALUATION_BM25_GENERATION = 1;

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const log = (message: string) => console.error(`[evaluate] ${message}`);
const seconds = (start: number) => Math.round((performance.now() - start) / 10) / 100;
const posix = (path: string) => relative(CODE_ROOT, path).split('\\').join('/');
const today = () => new Date().toISOString().slice(0, 10);
// Every file a subcommand writes is new: an existing file is never written over
const writeNew = (directory: string, files: ReadonlyArray<readonly [string, string]>) => {
  mkdirSync(directory, { recursive: true });
  for (const [name, content] of files) writeFileSync(join(directory, name), content, { flag: 'wx' });
};

interface Shared {
  db: Db;
  env: ReturnType<typeof readProjectEnv>;
  filesDir: string;
  snapshot: SnapshotTexts;
  machine: MachineInfo;
  code: CodeState;
}

interface QuestionInput {
  file: string;
  checksum: string;
  split: Split;
  questions: ResolvedQuestion[];
  unlocated: UnlocatedUnit[];
  relocated: RelocatedUnit[];
}

// The questions of the file, in the split asked for, resolved against the snapshot texts; the file
// must have the expected checksum when one is given, and the evaluation split no unlocated unit
function loadQuestions(file: string, split: Split, snapshot: SnapshotTexts, expectChecksum?: string): QuestionInput {
  const set = loadQuestionSet(resolve(CODE_ROOT, file));
  checkChecksum(file, set.checksum, expectChecksum);
  const { questions, unlocated, relocated } = resolveSplit(set.questions, split, snapshot.texts);
  for (const unit of unlocated) log(`unlocated unit of ${unit.questionId}: ${unit.document.slice(0, 12)} block ${unit.block}: ${unit.reason}`);
  for (const unit of relocated) log(`warning: a unit of ${unit.questionId} (${unit.document.slice(0, 12)} block ${unit.block}) was found once, in block ${unit.foundInBlock}`);
  return { file: posix(resolve(CODE_ROOT, file)), checksum: set.checksum, split, questions, unlocated, relocated };
}

interface RunRequest {
  chunk: string;
  embedding: string;
  method: RunOptions['method'];
  rerank: boolean;
  reranker?: string | undefined;
  k: number;
  stage: string;
  name?: string | undefined;
  out?: string | undefined;
  seed: number;
  codeTag: string;
  crossLingual: CrossLingualMode;
  // Another upstream provider for the query embeddings than the one the configuration pins; the
  // manifest records it, so the run's configuration hash differs from the pinned provider's
  embeddingProvider?: string | undefined;
}

interface RunOutcome {
  directory: string;
  manifest: EvaluationManifest;
  results: QuestionResult[];
  summary: RunSummaryWithUsage;
  runId: string;
}

type ChunkRow = NonNullable<Awaited<ReturnType<Db['chunkConfiguration']['findUnique']>>>;
type EmbeddingRow = NonNullable<Awaited<ReturnType<Db['embeddingConfiguration']['findUnique']>>>;
type RerankerRow = NonNullable<Awaited<ReturnType<Db['rerankerConfiguration']['findUnique']>>>;

// One configuration as the system the harness measures, with what its calls recorded
interface Arm {
  chunk: ChunkRow;
  embedding: EmbeddingRow;
  reranker: { row: RerankerRow; servedBy: Set<string> } | null;
  configuration: RetrievalConfiguration;
  generation: number;
  vectors: number;
  crossLingual: CrossLingualSetting | null;
  usage: { requests: number; tokens: number; servedBy: Set<string> };
  translations: { calls: number; failed: number; retries: TranslationRetry[]; servedBy: Set<string> };
  rerankRetries: RerankRetry[];
  system: SystemUnderTest;
}

// Builds the production retrieval of one index build as the chat builds it, after checking that
// the build is complete over the frozen corpus (runs.ts, checkBuild)
async function prepareArm(shared: Shared, request: Pick<RunRequest, 'chunk' | 'embedding' | 'method' | 'rerank' | 'reranker' | 'k' | 'crossLingual' | 'embeddingProvider'>): Promise<Arm> {
  const { db, env } = shared;
  const chunk = await db.chunkConfiguration.findUnique({ where: { name: request.chunk } });
  if (!chunk) throw new Error(`no chunk configuration "${request.chunk}"`);
  const row = await db.embeddingConfiguration.findUnique({ where: { name: request.embedding } });
  if (!row) throw new Error(`no embedding configuration "${request.embedding}"`);
  const embedding = request.embeddingProvider ? { ...row, provider: request.embeddingProvider } : row;
  const active = await db.activeConfiguration.findUnique({ where: { id: 1 }, include: { rerankerConfiguration: true } });

  // The evaluation reads the stage 1 build, never a later generation: since sources can be added on
  // the live site, the active generation of a configuration may hold documents that are not part
  // of the frozen corpus (decision log, Mon 19 Oct). The five stage 1 builds are generation 1.
  const generations = listGenerations(bm25Directory(shared.filesDir), chunk.name);
  const generation = EVALUATION_BM25_GENERATION;
  if (!generations.includes(generation)) throw new Error(`the stage 1 BM25 generation ${generation} of ${chunk.name} is not on the data volume (${bm25Directory(shared.filesDir)})`);
  const bm25 = readIndexFile(bm25Directory(shared.filesDir), chunk.name, generation);
  // And both branches are restricted to the document versions of the frozen corpus, so that a dense
  // vector of a later source can never enter a run either; every frozen document must be in a state
  // the dense search reads, or it would silently leave the dense branch and stay in BM25
  const frozenVersions = frozenVersionIds(
    await db.document.findMany({ where: { source: { location: { startsWith: 'snapshot:' } } }, select: { title: true, status: true, currentVersionId: true } })
  );
  // The build over the frozen corpus: the chunks of the BM25 file, of the chunk table and of the
  // vector table must be the same, or one branch would search a smaller corpus than the other
  const frozen = new Set(frozenVersions);
  const table = vectorTableName(embedding.name);
  const stored = await db.chunk.findMany({ where: { chunkConfigurationId: chunk.id, documentVersionId: { in: frozenVersions } }, select: { id: true } });
  const vectors =
    (
      await db.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM "${table}" e JOIN "Chunk" c ON c."id" = e."chunk_id" WHERE e."chunk_configuration_id" = $1::uuid AND c."documentVersionId" = ANY($2::uuid[])`,
        chunk.id,
        frozenVersions
      )
    )[0]?.n ?? 0;
  checkBuild({
    chunk: chunk.name,
    embedding: embedding.name,
    generation,
    bm25ChunkIds: bm25.chunks.filter(c => frozen.has(c.filters.documentVersionId)).map(c => c.id),
    storedChunkIds: stored.map(c => c.id),
    vectors
  });

  // The embedder as the chat builds it, with the query calls counted and their providers recorded
  const needsKey = backendOfEndpoint(embedding.endpoint) === 'openrouter';
  if (needsKey && !env.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY is not set, and every question must be embedded');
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
    { apiKey: env.OPENROUTER_API_KEY }
  );
  const usage = { requests: 0, tokens: 0, servedBy: new Set<string>() };
  const embedQuery = async (text: string) => {
    const result = await embedder.embed([text], 'query');
    usage.requests++;
    usage.tokens += result.tokens;
    for (const provider of result.servedBy) usage.servedBy.add(provider);
    return result.vectors[0]!;
  };

  // The reranker only when asked, from the named configuration, the active one, or the only one
  let reranker: { row: RerankerRow; adapter: RerankAdapter; servedBy: Set<string> } | null = null;
  if (request.rerank) {
    const row = request.reranker
      ? await db.rerankerConfiguration.findUnique({ where: { name: request.reranker } })
      : (active?.rerankerConfiguration ?? (await db.rerankerConfiguration.findMany()).reduce<RerankerRow | null>((only, candidate, _, all) => (all.length === 1 ? candidate : only), null));
    if (!row) throw new Error(request.reranker ? `no reranker configuration "${request.reranker}"` : 'no reranker configuration is active and more than one exists: give --reranker <name>');
    if (backendOfEndpoint(row.endpoint) === 'openrouter' && !env.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY is not set, and the reranker is called on every question');
    const adapter = createRerankAdapter({ name: row.name, model: row.model, endpoint: row.endpoint, provider: row.provider }, { apiKey: env.OPENROUTER_API_KEY });
    const servedBy = new Set<string>();
    reranker = {
      row,
      servedBy,
      adapter: {
        settings: adapter.settings,
        async rerank(query, documents) {
          const result = await adapter.rerank(query, documents);
          if (result.servedBy) servedBy.add(result.servedBy);
          return result;
        }
      }
    };
  }

  // N and the context budget are the evaluation method's, whatever the live site's active row holds
  if (active && (active.candidates !== EVAL_CANDIDATES || active.contextTokenBudget !== EVAL_CONTEXT_BUDGET)) {
    log(`note: the active configuration holds N = ${active.candidates} and a budget of ${active.contextTokenBudget}; the run uses the evaluation method's ${EVAL_CANDIDATES} and ${EVAL_CONTEXT_BUDGET}`);
  }
  const configuration: RetrievalConfiguration = {
    method: request.method,
    candidates: EVAL_CANDIDATES,
    rrfK: request.k,
    reranking: reranker ? { depth: reranker.row.depth, maxDocumentTokens: reranker.row.maxDocumentTokens } : false
  };
  const dependencies: RetrievalDependencies = {
    bm25,
    embedQuery,
    dense: createDenseSearcher(db, { embeddingConfiguration: embedding.name, chunkConfigurationId: chunk.id, dimensions: embedding.dimensions }),
    // The pinned XLM-R tokeniser cuts each chunk to the reranker's document limit (Section 6.3)
    ...(reranker && { reranker: reranker.adapter, rerankTokeniser: await loadTokeniser(), chunkTexts: (ids: readonly string[]) => loadChunkTexts(db, ids) })
  };
  // The chat's cross-lingual query, with the translator the chat builds from the generator
  // (apps/web/lib/chat/retrieval.ts), only when asked; each translation records its endpoint
  let crossLingual: { setting: CrossLingualSetting; translate: EvaluationTranslator } | null = null;
  const translations = { calls: 0, failed: 0, retries: [] as TranslationRetry[], servedBy: new Set<string>() };
  if (request.crossLingual !== 'off') {
    if (!isGeneratorConfigured(env)) throw new Error('--cross-lingual needs the generator, and GENERATOR_MODEL is not set in code/.env');
    const generator = createGenerator(loadGeneratorConfig(env));
    const translator = createServedQueryTranslator(generator);
    crossLingual = {
      setting: { from: request.crossLingual === 'both' ? ['hu', 'en'] : ['en'], translator: { ...generator.description } },
      translate: async (query, from, to) => {
        translations.calls++;
        try {
          const result = await translator(query, from, to);
          if (result.servedBy) translations.servedBy.add(result.servedBy);
          if (result.text === null) translations.failed++;
          return result;
        } catch (error) {
          translations.failed++;
          throw error;
        }
      }
    };
  }

  const rerankRetries: RerankRetry[] = [];
  const system = retrievalSystem({
    configuration,
    dependencies,
    loadChunks: ids => loadContextChunks(db, ids),
    contextBudget: EVAL_CONTEXT_BUDGET,
    snapshotDate: shared.snapshot.date,
    filters: { documentVersionIds: frozenVersions },
    languagePreference: CHAT_LANGUAGE_PREFERENCE,
    onRerankRetry: retry => {
      rerankRetries.push(retry);
      log(`reranking fell back on ${retry.questionId} (attempt ${retry.attempt}): ${retry.reason}; retrying`);
    },
    onTranslationRetry: retry => {
      translations.retries.push(retry);
      log(`the translation failed on ${retry.questionId} (attempt ${retry.attempt}): ${retry.reason}; retrying`);
    },
    ...(crossLingual && { crossLingual: { translate: crossLingual.translate, from: crossLingual.setting.from } })
  });
  return {
    chunk,
    embedding,
    reranker: reranker && { row: reranker.row, servedBy: reranker.servedBy },
    configuration,
    generation,
    vectors,
    crossLingual: crossLingual?.setting ?? null,
    usage,
    translations,
    rerankRetries,
    system
  };
}

async function executeRun(shared: Shared, input: QuestionInput, request: RunRequest): Promise<RunOutcome> {
  const { db } = shared;
  const name = request.name ?? runName(request.chunk, request.embedding, request.method, request.rerank, request.crossLingual !== 'off');
  const directory = resolve(CODE_ROOT, request.out ?? runDirectory(request.stage, name));
  if (existsSync(join(directory, 'manifest.json'))) throw new Error(`${posix(directory)} already holds a run; a run directory is never written over`);
  const startedAt = new Date();
  const started = performance.now();
  const arm = await prepareArm(shared, request);
  const { chunk, embedding, reranker, configuration, generation } = arm;

  // The language of every document version a marked unit lies in, for the strata and the language
  // of the hit (evaluation method, section 1)
  const unitDocuments = [...new Set(input.questions.flatMap(q => q.spanGroups.flatMap(group => group.map(span => span.document))))];
  const languageRows = await db.documentVersion.findMany({ where: { contentHash: { in: unitDocuments } }, select: { contentHash: true, document: { select: { language: true } } } });
  const documentLanguage = new Map(languageRows.map(row => [row.contentHash, row.document.language]));
  const unknown = unitDocuments.filter(document => !documentLanguage.has(document));
  if (unknown.length > 0) throw new Error(`${unknown.length} document versions of marked units are not registered, so their language is unknown: ${unknown.map(d => d.slice(0, 12)).join(', ')}`);

  log(
    `${name}: ${chunk.name} (${arm.vectors} vectors over the frozen corpus, BM25 generation ${generation}) with ${embedding.name}, ${request.method}, reranking ${reranker ? reranker.row.name : 'off'}, k = ${request.k}, ` +
      `cross-lingual query ${arm.crossLingual ? `for ${arm.crossLingual.from.join(' and ')} by ${arm.crossLingual.translator.model}` : 'off'}, ${input.questions.length} questions`
  );
  const results = await runEvaluation(input.questions, arm.system, { evidenceGate: false, gapIsBlank: gapIsBlankIn(shared.snapshot.texts), documentLanguage });
  const finishedAt = new Date();
  const translationsServedBy = [...arm.translations.servedBy].sort();
  const summary: RunSummaryWithUsage = {
    ...summarise(results),
    usage: {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      seconds: seconds(started),
      queryEmbedding: { requests: arm.usage.requests, tokens: arm.usage.tokens, usd: embeddingCostUsd(arm.usage.tokens, embedding.name), servedBy: [...arm.usage.servedBy].sort() },
      rerankServedBy: reranker ? [...reranker.servedBy].sort() : [],
      rerankRetries: arm.rerankRetries,
      ...(arm.crossLingual && { translations: { calls: arm.translations.calls, failed: arm.translations.failed, retries: arm.translations.retries, servedBy: translationsServedBy } })
    }
  };

  const contextBudget = EVAL_CONTEXT_BUDGET;
  const manifest = evaluationManifest({
    name,
    stage: request.stage,
    chunk: { name: chunk.name, strategy: chunk.strategy, size: chunk.size, overlap: chunk.overlap, tokeniser: chunk.tokeniser, bm25Generation: generation },
    embedding: {
      name: embedding.name,
      model: embedding.model,
      endpoint: embedding.endpoint,
      provider: embedding.provider,
      servedBy: summary.usage.queryEmbedding.servedBy,
      dimensions: embedding.dimensions,
      passagePrefix: embedding.passagePrefix,
      queryPrefix: embedding.queryPrefix,
      maxInputTokens: embedding.maxInputTokens
    },
    reranker: reranker
      ? { name: reranker.row.name, model: reranker.row.model, endpoint: reranker.row.endpoint, provider: reranker.row.provider, servedBy: summary.usage.rerankServedBy, depth: reranker.row.depth, maxDocumentTokens: reranker.row.maxDocumentTokens }
      : null,
    retrieval: {
      method: configuration.method,
      candidates: configuration.candidates,
      rrfK: configuration.rrfK,
      contextBudget,
      reranking: configuration.reranking,
      languagePreference: CHAT_LANGUAGE_PREFERENCE,
      ...(arm.crossLingual && { crossLingual: { ...arm.crossLingual, servedBy: translationsServedBy } })
    },
    questionSet: { checksum: input.checksum, questions: input.questions.length, file: input.file, split: input.split },
    snapshot: { date: shared.snapshot.date, checksum: shared.snapshot.checksum, dumps: shared.snapshot.dumps },
    code: shared.code,
    codeTag: { name: request.codeTag, commit: tagCommit(CODE_ROOT, request.codeTag) },
    machine: shared.machine,
    seed: request.seed,
    startedAt,
    unlocated: input.unlocated,
    relocated: input.relocated
  });
  if (manifest.codeTag.commit === null) log(`warning: the repository has no tag ${request.codeTag}; the manifest records the tag name without a commit`);

  writeRunFiles(directory, manifest, results, summary);
  const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  const run = await db.evaluationRun.create({
    data: {
      name,
      stage: request.stage,
      chunkConfigurationId: chunk.id,
      embeddingConfigurationId: embedding.id,
      retrievalMethod: request.method,
      reranking: reranker !== null,
      rerankerConfigurationId: reranker?.row.id ?? null,
      rrfK: request.k,
      questionSetChecksum: input.checksum,
      corpusSnapshotDate: new Date(`${shared.snapshot.date}T00:00:00Z`),
      codeTag: request.codeTag,
      seed: request.seed,
      startedAt,
      finishedAt,
      summary: json({ ...summary, configurationHashes: manifest.configurationHashes, directory: posix(directory) }),
      results: {
        create: results.map(r => ({
          questionId: r.questionId,
          rankedChunkIds: r.rankedChunkIds,
          metrics: r.metrics === null ? Prisma.JsonNull : json(r.metrics),
          latencyMs: Math.round(r.latencyMs)
        }))
      }
    },
    select: { id: true }
  });
  console.log(runSummaryLine(name, summary, { unlocated: input.unlocated.length, directory: posix(directory), runId: run.id }));
  return { directory, manifest, results, summary, runId: run.id };
}

async function runCommand(shared: Shared, options: RunOptions): Promise<void> {
  const input = loadQuestions(options.questions, options.split, shared.snapshot, options.expectChecksum);
  await executeRun(shared, input, options);
}

async function sweepCommand(shared: Shared, options: SweepOptions): Promise<void> {
  const input = loadQuestions(options.questions, options.split, shared.snapshot, options.expectChecksum);
  const chunks = options.chunks ?? CHUNK_CONFIGURATIONS.map(configuration => configuration.name);
  const date = today();
  const out = resolve(CODE_ROOT, options.out ?? `docs/runs/${SWEEP_STAGE}/${date}`);
  if (existsSync(join(out, 'sweep.json'))) throw new Error(`${posix(out)} already holds a sweep`);
  const cells: SweepCell[] = [];
  const runs: Array<{ k: number; chunk: string; directory: string; runId: string; means: RunSummary['means']; latencyMedianMs: number }> = [];
  for (const k of options.ks) {
    for (const chunk of chunks) {
      const name = runName(chunk, options.embedding, 'hybrid', false);
      const outcome = await executeRun(shared, input, {
        chunk,
        embedding: options.embedding,
        method: 'hybrid',
        rerank: false,
        k,
        stage: SWEEP_STAGE,
        name: `${name}-k${k}`,
        out: join(out, `k${k}`, name),
        seed: options.seed,
        codeTag: options.codeTag,
        // The sweep fixes k for the evaluation method's runs, which use the plain query
        crossLingual: 'off'
      });
      cells.push({ k, chunk, value: outcome.summary.means['recall@budget'] });
      runs.push({ k, chunk, directory: posix(outcome.directory), runId: outcome.runId, means: outcome.summary.means, latencyMedianMs: outcome.summary.latency.median });
    }
  }
  const rows = sweepTable(cells, chunks);
  const chosen = chooseK(rows);
  const record = {
    date,
    stage: SWEEP_STAGE,
    questionSet: { file: input.file, checksum: input.checksum, split: input.split, questions: input.questions.length, answerable: input.questions.filter(q => q.set === 'answerable').length },
    snapshot: { date: shared.snapshot.date, checksum: shared.snapshot.checksum },
    embedding: options.embedding,
    chunks,
    ks: options.ks,
    metric: 'recall@budget',
    rows,
    chosen,
    rule: 'the k with the highest mean Recall@budget across the chunk configurations; ties go to 10',
    code: shared.code,
    runs
  };
  writeNew(out, [
    ['sweep.json', JSON.stringify(record, null, 2) + '\n'],
    [
      'sweep.md',
      [
        `# k sweep of ${date}`,
        '',
        `Hybrid retrieval with ${options.embedding} over ${chunks.length} chunk configurations, ${input.questions.length} questions of the ${input.split} split of ${input.file} (sha256 ${input.checksum.slice(0, 12)}), snapshot ${shared.snapshot.date}. Mean Recall@budget per k; the highest mean wins and ties go to 10.`,
        '',
        sweepMarkdown(rows, chunks, chosen),
        `Chosen k = ${chosen}.`,
        ''
      ].join('\n')
    ]
  ]);
  console.log(`sweep: ${rows.map(row => `k = ${row.k} mean Recall@budget ${row.mean.toFixed(3)}`).join(', ')}; chosen k = ${chosen}; files in ${posix(out)}`);
}

interface StoredRun {
  id: string;
  directory: string;
  manifest: EvaluationManifest;
  results: QuestionResult[];
}

function readRun(directory: string): StoredRun {
  const read = (file: string) => {
    const path = join(directory, file);
    if (!existsSync(path)) throw new Error(`${posix(directory)} has no ${file}`);
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  };
  const manifest = read('manifest.json') as EvaluationManifest;
  return { id: manifest.name, directory: posix(directory), manifest, results: read('results.json') as QuestionResult[] };
}

function compareCommand(options: CompareOptions): void {
  const runs = options.runs.map(directory => readRun(resolve(CODE_ROOT, directory)));
  checkComparable(runs, {
    allowDevelopment: options.allowDevelopment,
    allowDirty: options.allowDirty,
    translationContrast: options.translationContrast,
    ...(options.expectChecksum && { expectChecksum: options.expectChecksum })
  });
  // The stratum is applied before the rule, so the interval, the sign test and the selection are
  // those of its questions alone
  const restricted = options.stratum ? runs.map(run => filterStratum(run, options.stratum!)) : runs;
  const scores = scoresFromRuns(restricted, options.metric);
  const questions = scores[0]!.values.length;
  const pairs = new Set(scores[0]!.values.map(v => v.cluster)).size;
  const comparisons = compareWithLeader(scores, { seed: options.seed });
  const latency = options.latency ? parseLatencyFile(readFileSync(resolve(CODE_ROOT, options.latency), 'utf8')) : undefined;
  const candidates = simplicityCandidates(options.simplicity, runs, latency);
  const selected = selectConfiguration(comparisons, candidates);
  const leader = comparisons.find(c => c.leader)!.id;
  const out = resolve(CODE_ROOT, options.out ?? join(dirname(resolve(CODE_ROOT, options.runs[0]!)), options.stratum ? `comparison-${options.stratum}` : 'comparison'));
  const record: ComparisonRecord = {
    metric: options.metric,
    stratum: options.stratum ?? null,
    questions,
    pairs,
    seed: options.seed,
    resamples: BOOTSTRAP_RESAMPLES,
    intervalMethod: INTERVAL_METHOD,
    runs: runs.map(run => ({ id: run.id, directory: run.directory, latencyMedianMs: latency?.get(run.id) ?? null, simplicity: candidates.find(c => c.id === run.id)!.simplicity })),
    latencyFile: options.latency ? posix(resolve(CODE_ROOT, options.latency)) : null,
    comparisons,
    leader,
    selected
  };
  const degenerate = comparisons.reduce((sum, c) => sum + (c.interval?.degenerate ?? 0), 0);
  writeNew(out, [
    ['comparison.json', comparisonJson(record)],
    ['comparison.csv', comparisonCsv(comparisons)],
    [
      'comparison.md',
      [
        `# Comparison on ${options.metric}${options.stratum ? `, stratum ${options.stratum}` : ''}`,
        '',
        `Runs: ${runs.map(run => run.id).join(', ')}. ${comparisonSample(questions, pairs)}${options.stratum ? ` of the stratum ${options.stratum}` : ''}${questions < DESCRIPTIVE_BELOW ? ` (fewer than ${DESCRIPTIVE_BELOW} questions: reported descriptively)` : ''}.`,
        `Paired cluster bootstrap-t interval (studentised) from ${BOOTSTRAP_RESAMPLES.toLocaleString('en-GB')} resamples of complete cross-lingual pairs, seed ${options.seed}; resamples with a zero standard error take an infinite t by the sign of their shift (${degenerate} such resamples over the ${comparisons.length - 1} intervals, per configuration in the table); a configuration is distinguished from the leader when the interval excludes zero and the sign test gives p < 0.05 (architecture.md, Section 10.3).`,
        `Simplicity order: ${options.simplicity.join(', ')}; runs of one place are separated by the median latency of the dedicated session${options.latency ? ` (${posix(resolve(CODE_ROOT, options.latency))})` : ' (no place is shared)'}, then by id.`,
        '',
        comparisonMarkdown(options.metric, comparisons),
        `Leader: ${leader}. Selected: ${selected}.`,
        ''
      ].join('\n')
    ]
  ]);
  console.log(
    `compare ${options.metric}${options.stratum ? ` (${options.stratum}, ${comparisonSample(questions, pairs)})` : ''}: leader ${leader} (${comparisons.find(c => c.leader)!.mean.toFixed(3)}), selected ${selected}; distinguished from the leader: ${comparisons.filter(c => c.distinguished).map(c => c.id).join(', ') || 'none'}; files in ${posix(out)}`
  );
}

// The threshold of the rule (evaluation method, section 6) from a development run, written into the
// configuration only with --write
async function calibrateCommand(options: CalibrateOptions, db: Db | null): Promise<void> {
  const run = readRun(resolve(CODE_ROOT, options.run));
  if (run.manifest.questionSet.split === 'evaluation') throw new Error(`${run.id} ran on the evaluation split alone; the threshold is calibrated on all questions (or, in the earlier records, the development split)`);
  const scale = runGateScale(run.manifest);
  const calibration = calibrate(run.results, scale);
  const out = resolve(CODE_ROOT, options.out ?? join(run.directory, 'calibration'));
  const target = thresholdTarget(run.manifest, scale);
  writeNew(out, [
    ['calibration.json', JSON.stringify({ run: run.id, directory: run.directory, target, written: options.write, ...calibration }, null, 2) + '\n'],
    ['calibration.md', calibrationMarkdown(run.id, calibration)]
  ]);
  if (options.write) {
    if (!db) throw new Error('--write needs the database');
    if (target.table === 'embedding') await db.embeddingConfiguration.update({ where: { name: target.name }, data: { threshold: calibration.threshold } });
    else await db.rerankerConfiguration.update({ where: { name: target.name }, data: { threshold: calibration.threshold } });
  }
  console.log(
    `calibrate ${run.id}: ${scale} threshold ${calibration.threshold}; false accepts ${calibration.falseAccept.count}/${calibration.falseAccept.n}, false refusals ${calibration.falseRefusePairs.count}/${calibration.falseRefusePairs.n} pairs (${calibration.falseRefuseQuestions.count}/${calibration.falseRefuseQuestions.n} questions, descriptive); ` +
      `${options.write ? `written to the ${target.table} configuration ${target.name}` : 'not written (--write stores it)'}; files in ${posix(out)}`
  );
}

// The gate decision at the frozen threshold (evaluation method, section 6), from the scores of an
// evaluation run; the thresholds are read from the run's configurations unless --threshold gives
// the one of its scale
async function refusalCheckCommand(options: RefusalCheckOptions, db: Db | null): Promise<void> {
  const run = readRun(resolve(CODE_ROOT, options.run));
  if (run.manifest.questionSet.split === 'development') throw new Error(`${run.id} ran on the development split alone; the refusal check reads all questions (or, in the earlier records, the evaluation split)`);
  const scale = runGateScale(run.manifest);
  let thresholds: EvidenceThresholds;
  if (options.threshold !== undefined) {
    thresholds = scale === 'rerank' ? { cosine: null, rerank: options.threshold } : { cosine: options.threshold, rerank: null };
  } else {
    if (!db) throw new Error('the frozen thresholds are read from the database unless --threshold gives one');
    const embedding = await db.embeddingConfiguration.findUnique({ where: { name: run.manifest.configuration.embedding.name }, select: { threshold: true } });
    const reranker = run.manifest.configuration.reranker ? await db.rerankerConfiguration.findUnique({ where: { name: run.manifest.configuration.reranker.name }, select: { threshold: true } }) : null;
    thresholds = { cosine: embedding?.threshold ?? null, rerank: reranker?.threshold ?? null };
  }
  const check = refusalCheck(run.results, scale, thresholds);
  const out = resolve(CODE_ROOT, options.out ?? join(run.directory, 'refusal-check'));
  writeNew(out, [
    ['refusal-check.json', JSON.stringify({ run: run.id, directory: run.directory, ...check }, null, 2) + '\n'],
    ['refusal-check.md', refusalCheckMarkdown(run.id, check)]
  ]);
  console.log(
    `refusal-check ${run.id}: false accepts ${check.falseAccept.count}/${check.falseAccept.n}, false refusals ${check.falseRefusePairs.count}/${check.falseRefusePairs.n} pairs (${check.pairRule}; ${check.falseRefuseQuestions.count}/${check.falseRefuseQuestions.n} questions, descriptive); files in ${posix(out)}`
  );
}

// The dedicated latency session over the configurations of the named runs (evaluation method, section 5)
async function latencyCommand(shared: Shared, options: LatencyOptions): Promise<void> {
  const runs = options.runs.map(directory => readRun(resolve(CODE_ROOT, directory)));
  const first = runs[0]!.manifest;
  for (const run of runs.slice(1)) {
    if (run.manifest.questionSet.checksum !== first.questionSet.checksum || run.manifest.questionSet.split !== first.questionSet.split) throw new Error(`${run.id} and ${runs[0]!.id} were not run on the same questions`);
  }
  for (const run of runs) {
    if (run.manifest.configuration.chunk['bm25Generation'] !== EVALUATION_BM25_GENERATION) throw new Error(`${run.id} read another BM25 generation than the stage 1 build`);
  }
  const input = loadQuestions(first.questionSet.file, first.questionSet.split, shared.snapshot, first.questionSet.checksum);
  // The answerable questions only (Section 10.3): the refusal questions are left out
  const queries = latencyQueries(input.questions);
  const arms = new Map<string, Arm>();
  for (const run of runs) {
    const { configuration } = run.manifest;
    const crossLingual = configuration.retrieval.crossLingual;
    arms.set(
      run.id,
      await prepareArm(shared, {
        chunk: configuration.chunk.name,
        embedding: configuration.embedding.name,
        method: configuration.retrieval.method as RunOptions['method'],
        rerank: configuration.reranker !== null,
        reranker: configuration.reranker?.name,
        k: configuration.retrieval.rrfK,
        crossLingual: crossLingual ? (crossLingual.from.includes('hu') ? 'both' : 'en') : 'off'
      })
    );
  }
  const schedule = latencySchedule([...arms.keys()], queries.map(q => q.id), options.repeats);
  const byId = new Map(queries.map(q => [q.id, q]));
  const startedAt = new Date();
  const calls: LatencyCall[] = [];
  log(`latency session: ${arms.size} arms, ${queries.length} queries (${LATENCY_QUESTIONS}), ${options.repeats} repeats, ${schedule.length} calls`);
  for (const [order, slot] of schedule.entries()) {
    const callStarted = new Date();
    try {
      const run = await arms.get(slot.arm)!.system.run(byId.get(slot.query)!);
      calls.push({ ...slot, order: order + 1, startedAt: callStarted.toISOString(), ms: run.latencyMs, ok: true, error: null });
    } catch (error) {
      calls.push({ ...slot, order: order + 1, startedAt: callStarted.toISOString(), ms: Number.NaN, ok: false, error: (error as Error).message });
      log(`call ${order + 1} (${slot.arm}, ${slot.query}) failed: ${(error as Error).message}`);
    }
  }
  const finishedAt = new Date();
  const report = latencyReport(calls);
  const medians = latencyMedians(report);
  const machine = `${shared.machine.cpu}, ${shared.machine.cpus} logical CPUs, ${shared.machine.memoryGb} GB, ${shared.machine.platform}, Node.js ${shared.machine.node}`;
  const info = {
    date: startedAt.toISOString().slice(0, 10),
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    machine,
    repeats: options.repeats,
    queries: queries.length,
    arms: runs.map(run => {
      const arm = arms.get(run.id)!;
      const servedBy = [...arm.usage.servedBy, ...(arm.reranker ? arm.reranker.servedBy : []), ...arm.translations.servedBy];
      return {
        arm: run.id,
        directory: run.directory,
        configuration: `${arm.chunk.name} with ${arm.embedding.name}, ${arm.configuration.method}, reranking ${arm.reranker ? arm.reranker.row.name : 'off'}, k = ${arm.configuration.rrfK}, cross-lingual query ${arm.crossLingual ? arm.crossLingual.from.join('+') : 'off'}`,
        servedBy: [...new Set(servedBy)].sort()
      };
    })
  };
  const out = resolve(CODE_ROOT, options.out ?? `docs/runs/latency/${info.date}`);
  writeNew(out, [
    ['latency.json', JSON.stringify({ ...info, questionSet: { file: input.file, checksum: input.checksum, split: input.split }, code: shared.code, report }, null, 2) + '\n'],
    ['latency-medians.json', JSON.stringify(medians, null, 2) + '\n'],
    ['latency.md', latencyMarkdown(info, report)],
    ['calls.csv', latencyCallsCsv(calls)]
  ]);
  console.log(`latency: ${report.map(arm => `${arm.arm} median ${arm.distribution.median} ms, p95 ${arm.distribution.p95} ms`).join('; ')}; medians for compare --latency in ${posix(join(out, 'latency-medians.json'))}`);
}

// Runs the queries of fn in a read-only transaction, so a measuring command can never write
function readOnly<T>(db: Db, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(
    async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return fn(tx);
    },
    { timeout: 120_000 }
  );
}

async function buildsCommand(db: Db, filesDir: string, options: BuildsOptions): Promise<void> {
  const out = resolve(CODE_ROOT, options.out);
  if (existsSync(out)) throw new Error(`${posix(out)} exists; a measurement is never written over`);
  const record = await readOnly(db, async tx => {
    const bigint = (value: bigint | number) => Number(value);
    const store: BuildStore = {
      chunkConfigurations: () => tx.chunkConfiguration.findMany({ select: { id: true, name: true } }),
      embeddingConfigurations: async () => (await tx.embeddingConfiguration.findMany({ select: { name: true, dimensions: true } })).map(e => ({ ...e, table: vectorTableName(e.name) })),
      vectors: async table =>
        (
          await tx.$queryRawUnsafe<Array<{ id: string; vectors: number; bytes: bigint | number }>>(
            `SELECT "chunk_configuration_id"::text AS id, count(*)::int AS vectors, coalesce(sum(pg_column_size("embedding")), 0)::bigint AS bytes FROM "${table}" GROUP BY 1`
          )
        ).map(row => ({ chunkConfigurationId: row.id, vectors: row.vectors, vectorBytes: bigint(row.bytes) })),
      tableSizes: async table => {
        const [sizes] = await tx.$queryRawUnsafe<Array<{ heap: bigint; total: bigint }>>(`SELECT pg_relation_size($1::regclass)::bigint AS heap, pg_total_relation_size($1::regclass)::bigint AS total`, table);
        const indexes = await tx.$queryRawUnsafe<Array<{ name: string; method: string; bytes: bigint }>>(
          `SELECT c.relname::text AS name, am.amname::text AS method, pg_relation_size(i.indexrelid)::bigint AS bytes FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am am ON am.oid = c.relam WHERE i.indrelid = $1::regclass ORDER BY 1`,
          table
        );
        return { heapBytes: bigint(sizes!.heap), totalBytes: bigint(sizes!.total), indexes: indexes.map(index => ({ name: index.name, method: index.method, bytes: bigint(index.bytes) })) };
      }
    };
    const directory = bm25Directory(filesDir);
    return measureBuilds(store, chunk => listGenerations(directory, chunk).map(generation => ({ generation, bytes: statSync(join(directory, indexFileName(chunk, generation))).size })));
  });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  console.log(`builds: ${record.builds.map(b => `${b.chunk} with ${b.embedding} ${b.vectors} vectors`).join(', ')}; written to ${posix(out)}`);
}

async function describeCommand(options: DescribeOptions, db: Db | null): Promise<void> {
  const set = loadQuestionSet(resolve(CODE_ROOT, options.questions));
  const snapshot = loadSnapshotTexts(CODE_ROOT);
  const documents = loadSnapshotDocuments(CODE_ROOT);
  const questions = set.questions.map(q => resolveQuestion(q, snapshot.texts));
  const chunks = new Map<string, ChunkSpan[]>();
  if (db) {
    await readOnly(db, async tx => {
      const frozen = (await tx.document.findMany({ where: { source: { location: { startsWith: 'snapshot:' } } }, select: { currentVersionId: true } })).flatMap(d => (d.currentVersionId ? [d.currentVersionId] : []));
      const configurations = (await tx.chunkConfiguration.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } })).filter(c => !options.chunks || options.chunks.includes(c.name));
      for (const name of options.chunks ?? []) if (!configurations.some(c => c.name === name)) throw new Error(`no chunk configuration "${name}"`);
      for (const configuration of configurations) {
        const rows = await tx.chunk.findMany({
          where: { chunkConfigurationId: configuration.id, documentVersionId: { in: frozen } },
          select: { bodyStart: true, bodyEnd: true, tokenCount: true, documentVersion: { select: { contentHash: true } } }
        });
        chunks.set(configuration.name, rows.map(row => ({ document: row.documentVersion.contentHash, bodyStart: row.bodyStart, bodyEnd: row.bodyEnd, tokenCount: row.tokenCount })));
      }
    });
  }
  const description = describeSet({ questions, documents, sourceCap: options.sourceCap, contextBudget: EVAL_CONTEXT_BUDGET, chunks });
  const out = resolve(CODE_ROOT, options.out ?? `docs/runs/describe/${today()}`);
  writeNew(out, [
    ['description.json', JSON.stringify({ file: posix(resolve(CODE_ROOT, options.questions)), checksum: set.checksum, snapshot: { date: snapshot.date, checksum: snapshot.checksum }, ...description }, null, 2) + '\n'],
    ['description.md', descriptionMarkdown(options.questions, description)]
  ]);
  console.log(
    `describe: ${description.questions.pairs} pairs over ${description.sourceCap.distinctDocuments} documents (largest ${description.sourceCap.largest}), median stem overlap ${description.stemOverlap.median.toFixed(2)}, ` +
      `${description.configurations.length > 0 ? description.configurations.map(c => `${c.configuration} median ${c.medianTokens} tokens`).join(', ') : 'no chunk measures'}; files in ${posix(out)}`
  );
}

function toolChoiceCommand(options: ToolChoiceOptions): void {
  const set = loadQuestionSet(resolve(CODE_ROOT, options.questions));
  const score = scoreToolChoice(set.questions, parseToolTraces(readFileSync(resolve(CODE_ROOT, options.traces), 'utf8')));
  if (score.unknownTraces.length > 0) log(`warning: traces of questions that are not personal-form questions of the file: ${score.unknownTraces.join(', ')}`);
  if (options.out) {
    const out = resolve(CODE_ROOT, options.out);
    writeNew(out, [
      ['tool-choice.json', JSON.stringify({ questions: posix(resolve(CODE_ROOT, options.questions)), traces: posix(resolve(CODE_ROOT, options.traces)), ...score }, null, 2) + '\n'],
      ['tool-choice.md', toolChoiceMarkdown(score)]
    ]);
  }
  console.log(`tool-choice: ${score.correct} of ${score.total} correct (at least ${score.required} required: ${score.passed ? 'passed' : 'failed'}); ${score.missed} missed and ${score.unnecessary} unnecessary tool calls`);
}

async function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const db = createDb();
  try {
    return await fn(db);
  } finally {
    await db.$disconnect();
  }
}

// The development run and the evaluation run of one configuration as one run on all questions
function mergeCommand(options: MergeOptions): void {
  const development = readRun(resolve(CODE_ROOT, options.development));
  const evaluation = readRun(resolve(CODE_ROOT, options.evaluation));
  const { manifest, results } = mergeRuns(development, evaluation, options.stage);
  const directory = resolve(CODE_ROOT, options.out);
  const summary = summarise(results);
  writeRunFiles(directory, manifest, results, summary);
  console.log(`merge ${manifest.name}: ${summary.answerable} answerable, ${summary.refusal} refusal, Recall@budget ${summary.means['recall@budget'].toFixed(3)}, Recall@5 ${summary.means['recall@5'].toFixed(3)}, MRR@10 ${summary.means['mrr@10'].toFixed(3)}, files in ${posix(directory)}`);
}

async function main(): Promise<void> {
  const options = parseEvaluateArgs(process.argv.slice(2));
  // The subcommands that read only files, and those that need the database alone
  switch (options.command) {
    case 'compare':
      return compareCommand(options);
    case 'merge':
      return mergeCommand(options);
    case 'tool-choice':
      return toolChoiceCommand(options);
    case 'calibrate':
      return options.write ? withDb(db => calibrateCommand(options, db)) : calibrateCommand(options, null);
    case 'refusal-check':
      return options.threshold !== undefined ? refusalCheckCommand(options, null) : withDb(db => refusalCheckCommand(options, db));
    case 'describe':
      return options.offline ? describeCommand(options, null) : withDb(db => describeCommand(options, db));
    default:
      break;
  }
  const env = readProjectEnv();
  if (!env.FILES_DIR) throw new Error('FILES_DIR is not set, so the BM25 index files cannot be found');
  const filesDir = env.FILES_DIR;
  if (options.command === 'builds') return withDb(db => buildsCommand(db, filesDir, options));
  const snapshot = loadSnapshotTexts(CODE_ROOT);
  await withDb(async db => {
    const shared: Shared = { db, env, filesDir, snapshot, machine: machineInfo(), code: codeState(CODE_ROOT) };
    if (shared.code.dirty) log('the working tree has uncommitted changes; the manifest records the commit with the dirty flag');
    if (options.command === 'run') await runCommand(shared, options);
    else if (options.command === 'sweep') await sweepCommand(shared, options);
    else if (options.command === 'latency') await latencyCommand(shared, options);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
}
