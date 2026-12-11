import { execFileSync } from 'node:child_process';
import type { QuestionResult, RerankRetry, RunSummary, TranslationRetry } from './harness.ts';
import { buildManifest, type CodeState, type MachineInfo, type ModelRecord, type RunManifest } from './manifest.ts';
import { METRIC_NAMES, type MetricName } from './metrics.ts';
import { resolveQuestion, type DocumentText, type Question, type ResolvedQuestion } from './questions.ts';
import type { Comparison, ConfigurationScores, SelectionCandidate } from './stats.ts';

// The pure parts of the evaluation command (architecture.md, Sections 10.1 to 10.3): the naming of
// a run and its directory, the manifest assembled from what the command read, the choice rule of
// the k sweep, and the pairing of per-question results for the comparison. The command itself
// (cli/evaluate.ts) reads the database and the files and calls these.

export const DEFAULT_K = 10;
// The sweep of Section 10.1, with the tie going to the value argued in Section 6.3
export const K_SWEEP: readonly number[] = [5, 10, 20, 60];
export const K_TIE = 10;
// The tag of the parser and chunker code the stage 1 builds were made from
export const DEFAULT_CODE_TAG = 'eval-code-2026-10-19';
// Recorded in every manifest; the evaluation method fixes the seed of the comparative runs
export const DEFAULT_SEED = 20261015;
export const SWEEP_STAGE = 'k-sweep';
// The retrieval settings of every comparative run (docs/evaluation-method.md, section 3): fixed here, not
// read from the live site's active configuration, which an administrator may change
export const EVAL_CANDIDATES = 30;
export const EVAL_CONTEXT_BUDGET = 3000;
// Recall@budget reads the context the deployed chat builds (harness.ts, CHAT_LANGUAGE_PREFERENCE)
export const EVAL_LANGUAGE_PREFERENCE = 'context';

export type Split = 'development' | 'evaluation' | 'all';
export const SPLITS: readonly Split[] = ['development', 'evaluation', 'all'];

const LABEL = /^[\w.-]+$/u;

export function isMetricName(value: string): value is MetricName {
  return (METRIC_NAMES as readonly string[]).includes(value);
}

// <chunk>-<embedding>-<method>[-rerank][-translate], the leaf of the run directory and the default
// run name; -translate marks a run with the chat's cross-lingual query
export function runName(chunk: string, embedding: string, method: string, rerank: boolean, translate = false): string {
  return `${chunk}-${embedding}-${method}${rerank ? '-rerank' : ''}${translate ? '-translate' : ''}`;
}

// docs/runs/<stage>/<name>, relative to the workspace root, with forward slashes on every platform
export function runDirectory(stage: string, name: string): string {
  for (const label of [stage, name]) if (!LABEL.test(label)) throw new Error(`"${label}" cannot name a run directory`);
  return `docs/runs/${stage}/${name}`;
}

export function selectSplit<T extends Pick<Question, 'split'>>(questions: readonly T[], split: Split): T[] {
  return split === 'all' ? [...questions] : questions.filter(q => q.split === split);
}

// Fails unless the question file is the one the caller froze (--expect-checksum)
export function checkChecksum(what: string, actual: string, expected: string | undefined): void {
  if (expected !== undefined && actual !== expected.toLowerCase()) throw new Error(`${what} has checksum ${actual}, not the expected ${expected}`);
}

export interface RelocatedUnit {
  questionId: string;
  document: string;
  block: number;
  foundInBlock: number;
  text: string;
}

export interface ResolvedSplit {
  questions: ResolvedQuestion[];
  unlocated: UnlocatedUnit[];
  relocated: RelocatedUnit[];
}

// The questions of one split resolved against the snapshot texts. A question of the evaluation
// split with an unlocated unit would be scored on the groups that remain, so it is refused, as
// check-questions refuses it
export function resolveSplit(questions: readonly Question[], split: Split, texts: ReadonlyMap<string, DocumentText>): ResolvedSplit {
  const resolved = selectSplit(questions, split).map(question => resolveQuestion(question, texts));
  if (resolved.length === 0) throw new Error(`the question file holds no question of the ${split} split`);
  const unlocated = resolved.flatMap(q => q.unlocated.map(({ unit, reason }) => ({ questionId: q.id, document: unit.document, block: unit.block, text: unit.text, reason })));
  const relocated = resolved.flatMap(q => q.relocated.map(({ unit, block }) => ({ questionId: q.id, document: unit.document, block: unit.block, foundInBlock: block, text: unit.text })));
  const held = resolved.filter(q => q.split === 'evaluation' && q.unlocated.length > 0).map(q => q.id);
  if (held.length > 0) throw new Error(`questions of the evaluation split have unlocated units (${held.join(', ')}): run check-questions and correct the file`);
  return { questions: resolved, unlocated, relocated };
}

// The document states the dense search reads (packages/db, dense.ts); a frozen document in any
// other state, or without a current version, would drop out of the dense branch only
export const SEARCHABLE_STATUSES: readonly string[] = ['active', 'missing'];

export function frozenVersionIds(documents: ReadonlyArray<{ title: string; status: string; currentVersionId: string | null }>): string[] {
  if (documents.length === 0) throw new Error('no document of the frozen corpus is registered: run register-snapshot first');
  const unsearchable = documents.filter(d => d.currentVersionId === null || !SEARCHABLE_STATUSES.includes(d.status));
  if (unsearchable.length > 0) {
    const listed = unsearchable.map(d => `${d.title} (${d.currentVersionId === null ? 'no current version' : `status ${d.status}`})`).join('; ');
    throw new Error(`${unsearchable.length} document${unsearchable.length === 1 ? '' : 's'} of the frozen corpus cannot be searched by the dense branch: ${listed}`);
  }
  return documents.map(d => d.currentVersionId!);
}

export interface BuildCheckInput {
  chunk: string;
  embedding: string;
  generation: number;
  // The chunk ids of the BM25 file whose document version is one of the frozen corpus
  bm25ChunkIds: readonly string[];
  // The chunk ids of the configuration over the frozen versions in the chunk table
  storedChunkIds: readonly string[];
  // The vectors of the embedding configuration over the same chunks
  vectors: number;
}

// The index build a run reads must be complete over the frozen corpus: every chunk the BM25 file
// ranks is in the chunk table (the loader would skip a missing one), the file holds every stored
// chunk, and the vector table holds one vector per stored chunk, so neither branch silently sees a
// smaller corpus than the other
export function checkBuild(input: BuildCheckInput): void {
  const stored = new Set(input.storedChunkIds);
  const indexed = new Set(input.bm25ChunkIds);
  const build = `${input.chunk} (BM25 generation ${input.generation}) with ${input.embedding}`;
  const list = (ids: readonly string[]) => `${ids.slice(0, 3).join(', ')}${ids.length > 3 ? ', ...' : ''}`;
  const missing = [...indexed].filter(id => !stored.has(id));
  if (missing.length > 0) throw new Error(`${missing.length} chunks of the BM25 file of ${build} are not in the chunk table (${list(missing)}): the chunks were rebuilt after the file`);
  const unindexed = [...stored].filter(id => !indexed.has(id));
  if (unindexed.length > 0) throw new Error(`${unindexed.length} stored chunks of the frozen corpus are not in the BM25 file of ${build} (${list(unindexed)})`);
  if (input.vectors !== stored.size) throw new Error(`the vector table of ${build} holds ${input.vectors} vectors over the frozen corpus, not one for each of its ${stored.size} chunks`);
}

// The commit a tag points to, or null when the repository has no such tag
export function tagCommit(cwd: string, tag: string, git: (args: string[]) => string = args => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })): string | null {
  try {
    const commit = git(['rev-parse', '--verify', '--quiet', `${tag}^{commit}`]).trim();
    return /^[0-9a-f]{40}$/u.test(commit) ? commit : null;
  } catch {
    return null;
  }
}

export interface UnlocatedUnit {
  questionId: string;
  document: string;
  block: number;
  text: string;
  reason: string;
}

// The run manifest of Section 10.2 with what the evaluation command adds to the harness's record:
// the BM25 generation inside the chunk record, the code tag of the builds, the question file and
// split, the dumps the ground truth was resolved against, and the units that could not be located
export interface EvaluationManifest extends RunManifest {
  codeTag: { name: string; commit: string | null };
  questionSet: RunManifest['questionSet'] & { file: string; split: Split };
  snapshot: RunManifest['snapshot'] & { dumps: Array<{ path: string; sha256: string }> };
  unlocated: UnlocatedUnit[];
  // Units found once in their document version but outside their recorded block
  relocated: RelocatedUnit[];
}

export interface EvaluationManifestInput {
  name: string;
  stage: string;
  chunk: { name: string; strategy: string; size: number; overlap: number; tokeniser: string; bm25Generation: number };
  embedding: ModelRecord & { dimensions: number; passagePrefix: string; queryPrefix: string; maxInputTokens: number };
  reranker: (ModelRecord & { depth: number; maxDocumentTokens: number }) | null;
  retrieval: RunManifest['configuration']['retrieval'];
  questionSet: EvaluationManifest['questionSet'];
  snapshot: EvaluationManifest['snapshot'];
  code: CodeState;
  codeTag: EvaluationManifest['codeTag'];
  machine?: MachineInfo;
  seed: number;
  startedAt?: Date;
  unlocated: UnlocatedUnit[];
  relocated?: RelocatedUnit[];
}

export function evaluationManifest(input: EvaluationManifestInput): EvaluationManifest {
  const { chunk, embedding, reranker, retrieval, codeTag, unlocated, relocated = [], questionSet, snapshot, ...rest } = input;
  const manifest = buildManifest({
    ...rest,
    configuration: { chunk: { ...chunk }, embedding: { ...embedding }, reranker: reranker && { ...reranker }, retrieval },
    questionSet: { checksum: questionSet.checksum, questions: questionSet.questions },
    snapshot: { date: snapshot.date, checksum: snapshot.checksum }
  });
  return { ...manifest, codeTag, questionSet, snapshot, unlocated, relocated };
}

// What happened during the run, written beside the summary and kept out of the manifest, which
// records only what defines the run (buildManifest's rule for the served-by lists)
export interface RunUsage {
  startedAt: string;
  finishedAt: string;
  seconds: number;
  queryEmbedding: { requests: number; tokens: number; usd: number | null; servedBy: string[] };
  rerankServedBy: string[];
  // Reranker calls that failed and were retried (harness.ts); a run whose reranking still failed
  // has no files at all
  rerankRetries: RerankRetry[];
  // Translation calls of the cross-lingual query, those that failed, the retries they caused and the
  // endpoints that served them; absent when it was off. A run whose translation still failed after
  // its retries has no files at all
  translations?: { calls: number; failed: number; retries: TranslationRetry[]; servedBy: string[] };
}

export interface RunSummaryWithUsage extends RunSummary {
  usage: RunUsage;
}

const fixed = (value: number, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');

// One line per run, as the worker's build command prints one per build
export function runSummaryLine(name: string, summary: RunSummaryWithUsage, extra: { unlocated: number; directory: string; runId: string | null }): string {
  const cost = summary.usage.queryEmbedding.usd === null ? 'unknown price' : `USD ${summary.usage.queryEmbedding.usd.toFixed(7)}`;
  const served = summary.usage.queryEmbedding.servedBy.join(', ') || 'nobody';
  return (
    `run ${name}: ${summary.answerable} answerable, ${summary.refusal} refusal, ` +
    `Recall@budget ${fixed(summary.means['recall@budget'])}, Recall@5 ${fixed(summary.means['recall@5'])}, MRR@10 ${fixed(summary.means['mrr@10'])}, nDCG@10 ${fixed(summary.means['ndcg@10'])}, ` +
    `median latency ${fixed(summary.latency.median, 0)} ms, ${extra.unlocated} unlocated units, ` +
    `${summary.usage.queryEmbedding.requests} query embeddings (${summary.usage.queryEmbedding.tokens} tokens, ${cost}, served by ${served}), ` +
    (summary.usage.rerankRetries.length > 0 ? `${summary.usage.rerankRetries.length} reranker retries, ` : '') +
    (summary.usage.translations
      ? `${summary.usage.translations.calls} translations (served by ${summary.usage.translations.servedBy.join(', ') || 'unnamed endpoints'}${summary.usage.translations.retries.length > 0 ? `, ${summary.usage.translations.retries.length} retries` : ''}), `
      : '') +
    `${summary.usage.seconds} s, files in ${extra.directory}${extra.runId ? `, run ${extra.runId}` : ''}`
  );
}

// The k sweep (Section 10.1): one cell per (k, chunk configuration), the mean across the chunk
// configurations per k, and the choice rule
export interface SweepCell {
  k: number;
  chunk: string;
  value: number;
}

export interface SweepRow {
  k: number;
  values: Record<string, number>;
  mean: number;
}

export function sweepTable(cells: readonly SweepCell[], chunks: readonly string[]): SweepRow[] {
  const ks = [...new Set(cells.map(cell => cell.k))].sort((x, y) => x - y);
  return ks.map(k => {
    const values: Record<string, number> = {};
    for (const chunk of chunks) {
      const cell = cells.find(c => c.k === k && c.chunk === chunk);
      if (!cell) throw new Error(`the sweep has no value for k = ${k} and ${chunk}`);
      values[chunk] = cell.value;
    }
    return { k, values, mean: chunks.reduce((sum, chunk) => sum + values[chunk]!, 0) / chunks.length };
  });
}

// The k with the highest mean; among equal means the tie value when it is one of them, otherwise
// the smallest of them
export function chooseK(rows: ReadonlyArray<{ k: number; mean: number }>, tie: number = K_TIE, tolerance = 1e-12): number {
  if (rows.length === 0) throw new Error('the sweep has no rows');
  const best = Math.max(...rows.map(row => row.mean));
  const top = rows.filter(row => best - row.mean <= tolerance).map(row => row.k).sort((x, y) => x - y);
  return top.includes(tie) ? tie : top[0]!;
}

export function sweepMarkdown(rows: readonly SweepRow[], chunks: readonly string[], chosen: number, metric = 'Recall@budget'): string {
  return [
    `| k | ${chunks.join(' | ')} | Mean ${metric} |`,
    `|---|${chunks.map(() => '---').join('|')}|---|`,
    ...rows.map(row => `| ${row.k}${row.k === chosen ? ' (chosen)' : ''} | ${chunks.map(chunk => fixed(row.values[chunk]!)).join(' | ')} | ${fixed(row.mean)} |`),
    ''
  ].join('\n');
}

// The per-question values of one metric under each run, paired by question id, with the
// cross-lingual pair as the cluster of the bootstrap (Section 10.3)
export interface RunRecord {
  id: string;
  results: readonly QuestionResult[];
}

export function scoresFromRuns(runs: readonly RunRecord[], metric: MetricName): ConfigurationScores[] {
  const ids = new Set(runs.map(run => run.id));
  if (ids.size !== runs.length) throw new Error('two runs of the comparison have the same name');
  const scores = runs.map(run => ({
    id: run.id,
    values: run.results
      .filter(r => r.metrics !== null)
      .map(r => {
        if (r.pairId === null) throw new Error(`question ${r.questionId} of ${run.id} has no pair, so it cannot be clustered`);
        const value = r.metrics![metric];
        // A run recorded before a metric existed (MRR over the whole list was "mrr") does not have it
        if (typeof value !== 'number') throw new Error(`question ${r.questionId} of ${run.id} has no ${metric}: the run was recorded before the metric existed`);
        return { questionId: r.questionId, cluster: r.pairId, value };
      })
  }));
  const reference = scores[0];
  if (reference) {
    const key = (s: ConfigurationScores) => s.values.map(v => v.questionId).sort().join(' ');
    for (const other of scores.slice(1)) if (key(other) !== key(reference)) throw new Error(`${other.id} and ${reference.id} were not run on the same questions`);
  }
  return scores;
}

// The strata a comparison may be restricted to (evaluation method, section 4): the language strata of the
// answers, the other-language-only questions, and the language of the question
export const COMPARISON_STRATA = ['both-language', 'one-language', 'other-language-only', 'hu', 'en'] as const;
export type ComparisonStratum = (typeof COMPARISON_STRATA)[number];
// Below this a stratum is reported descriptively (evaluation method, section 4)
export const DESCRIPTIVE_BELOW = 10;

// The answerable results of a run that belong to the stratum. The language strata come from the
// language record of each result, so a run without it cannot be restricted to them; the bootstrap
// keeps the cross-lingual pair as its cluster, which may then hold one question only
export function filterStratum(run: RunRecord, stratum: ComparisonStratum): RunRecord {
  const member = (r: QuestionResult): boolean => {
    if (stratum === 'hu' || stratum === 'en') return r.language === stratum;
    if (r.languages === null) throw new Error(`question ${r.questionId} of ${run.id} records no language stratum, so the run cannot be restricted to ${stratum}`);
    return stratum === 'other-language-only' ? r.languages.otherLanguageOnly : r.languages.stratum === stratum;
  };
  const results = run.results.filter(r => r.metrics !== null && member(r));
  if (results.length === 0) throw new Error(`${run.id} has no answerable question in the stratum ${stratum}`);
  return { id: run.id, results };
}

// Position of each run in the order of the common base (evaluation method, section 4). An entry names a
// run exactly or as the prefix before a hyphen (so a chunk configuration names its run); an exact
// name wins over a prefix, so that "...-bm25" names its run beside "...-bm25-rerank". Entries
// joined by "+" share one position. The order must place every run. The latency that
// breaks a tie of position is the median of the dedicated latency session (evaluation method, section 5),
// never that of the accuracy run, which mixes in the refusal questions and the provider's cold
// calls; when two runs share a position, that latency is required for both.
export function simplicityCandidates(order: readonly string[], runs: ReadonlyArray<{ id: string }>, latency?: ReadonlyMap<string, number>): SelectionCandidate[] {
  const position = new Map<string, number>();
  order.forEach((place, i) => {
    for (const entry of place.split('+').map(part => part.trim())) {
      const exact = runs.filter(run => run.id === entry);
      const matches = exact.length > 0 ? exact : runs.filter(run => run.id.startsWith(`${entry}-`));
      if (matches.length !== 1) throw new Error(`simplicity entry "${entry}" matches ${matches.length} runs`);
      if (position.has(matches[0]!.id)) throw new Error(`run ${matches[0]!.id} appears twice in the simplicity order`);
      position.set(matches[0]!.id, i);
    }
  });
  const unplaced = runs.filter(run => !position.has(run.id)).map(run => run.id);
  if (unplaced.length > 0) throw new Error(`the simplicity order does not place ${unplaced.join(', ')}; it must cover every run`);
  for (const run of runs) {
    const shared = runs.some(other => other.id !== run.id && position.get(other.id) === position.get(run.id));
    if (shared && latency?.get(run.id) === undefined) throw new Error(`${run.id} shares its place in the simplicity order, so the latency of the dedicated session decides: give --latency with a median for it`);
  }
  return runs.map(run => ({ id: run.id, simplicity: position.get(run.id)!, latencyMs: latency?.get(run.id) ?? null }));
}

// The latency file of compare: a JSON object of run name to the median retrieval latency in ms of
// the dedicated session
export function parseLatencyFile(content: string): Map<string, number> {
  const value = JSON.parse(content) as unknown;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('the latency file must hold a JSON object of run name to median latency in ms');
  return new Map(
    Object.entries(value as Record<string, unknown>).map(([id, ms]) => {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) throw new Error(`the latency of ${id} is not a non-negative number of ms`);
      return [id, ms];
    })
  );
}

export interface ComparabilityOptions {
  // Admits runs of the development split alone, all of one split
  allowDevelopment?: boolean;
  // Admits runs made from a working tree with uncommitted changes
  allowDirty?: boolean;
  expectChecksum?: string;
  // The translation contrast (evaluation method, section 3): the runs differ in the cross-lingual
  // query and in nothing else of their configuration
  translationContrast?: boolean;
}

// The cross-lingual setting of a run as one comparable string; "off" when the run did not use it
export function translationSetting(manifest: Pick<EvaluationManifest, 'configuration'>): string {
  const setting = manifest.configuration.retrieval.crossLingual;
  return setting ? `${[...setting.from].sort().join('+')} by ${setting.translator.model} (${setting.translator.provider})` : 'off';
}

// The context assembler's language rule of a run; a manifest without it predates the record and
// used the ranked-list rule
export function languagePreferenceOf(manifest: Pick<EvaluationManifest, 'configuration'>): 'ranked_list' | 'context' {
  return manifest.configuration.retrieval.languagePreference ?? 'ranked_list';
}

// Runs are compared only when they answer the same questions under the same fixed conditions:
// the question file, the split, the snapshot, N, the context budget, the context assembler's
// language rule, the fusion constant and the tagged code, all read from the manifests; and only
// runs from a clean working tree
export function checkComparable(runs: ReadonlyArray<{ id: string; manifest: EvaluationManifest }>, options: ComparabilityOptions = {}): void {
  const first = runs[0];
  if (!first) return;
  for (const { id, manifest } of runs) {
    checkChecksum(`the question file of ${id}`, manifest.questionSet.checksum, options.expectChecksum);
    const split = manifest.questionSet.split;
    // A comparison reads all questions of the set (evaluation method, section 4), or the evaluation
    // split of the records made before the splits were joined
    if (split === 'development' && !options.allowDevelopment) {
      throw new Error(`${id} ran on the development split alone; a comparison reads all questions (--allow-development admits development runs)`);
    }
    if (manifest.code.dirty && !options.allowDirty) throw new Error(`${id} ran from a working tree with uncommitted changes (--allow-dirty admits it)`);
    const { candidates, contextBudget } = manifest.configuration.retrieval;
    if (candidates !== EVAL_CANDIDATES || contextBudget !== EVAL_CONTEXT_BUDGET) {
      throw new Error(`${id} ran with N = ${candidates} and a context budget of ${contextBudget}, not the evaluation method's ${EVAL_CANDIDATES} and ${EVAL_CONTEXT_BUDGET}`);
    }
    const preference = languagePreferenceOf(manifest);
    if (preference !== EVAL_LANGUAGE_PREFERENCE) {
      throw new Error(`${id} assembled its context with the ${preference} language rule, not the chat's ${EVAL_LANGUAGE_PREFERENCE} rule, so its Recall@budget is not the deployed context`);
    }
  }
  const fields: Array<[string, (m: EvaluationManifest) => unknown]> = [
    ['question-set checksum', m => m.questionSet.checksum],
    ['split', m => m.questionSet.split],
    ['snapshot checksum', m => m.snapshot.checksum],
    ['candidates N', m => m.configuration.retrieval.candidates],
    ['context budget', m => m.configuration.retrieval.contextBudget],
    ['context language rule', languagePreferenceOf],
    ['fusion constant k', m => m.configuration.retrieval.rrfK],
    ['code tag', m => `${m.codeTag.name} ${m.codeTag.commit ?? '(no commit)'}`]
  ];
  for (const [name, read] of fields) {
    const reference = read(first.manifest);
    for (const { id, manifest } of runs.slice(1)) {
      const value = read(manifest);
      if (value !== reference) throw new Error(`${id} and ${first.id} differ in the ${name} (${String(value)} against ${String(reference)}), so they cannot be compared`);
    }
  }
  // The cross-lingual query is a run setting like the others, except in the declared translation
  // contrast, where it is the only setting that differs
  const settings = new Set(runs.map(run => translationSetting(run.manifest)));
  if (!options.translationContrast) {
    if (settings.size > 1) throw new Error(`the runs differ in the cross-lingual query (${[...settings].join('; ')}); only the declared translation contrast (--translation-contrast) compares them`);
    return;
  }
  if (settings.size !== runs.length) throw new Error('a translation contrast compares runs that each use a different cross-lingual setting');
  const configuration = (m: EvaluationManifest) => `${m.configurationHashes.build} ${m.configuration.retrieval.method} ${m.configurationHashes.reranker ?? 'no reranker'}`;
  for (const { id, manifest } of runs.slice(1)) {
    if (configuration(manifest) !== configuration(first.manifest)) throw new Error(`${id} and ${first.id} differ in more than the cross-lingual query (build, method or reranker), so they are not a translation contrast`);
  }
}

export interface ComparisonRecord {
  metric: MetricName;
  // The stratum the results were restricted to before the decision rule; null for all questions
  stratum: ComparisonStratum | null;
  // Answerable questions and pairs the rule read
  questions: number;
  pairs: number;
  seed: number;
  resamples: number;
  // The interval of the decision rule (stats.ts, INTERVAL_METHOD)
  intervalMethod: string;
  // Medians of the dedicated latency session, null for a run the file does not name
  runs: Array<{ id: string; directory: string; latencyMedianMs: number | null; simplicity: number }>;
  latencyFile: string | null;
  comparisons: Comparison[];
  leader: string;
  selected: string;
}
