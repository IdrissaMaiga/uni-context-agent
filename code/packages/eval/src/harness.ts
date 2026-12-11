import {
  assembleContext,
  retrieve,
  retrieveContextCrossLingual,
  type AssembleOptions,
  type ContextChunk,
  type QueryTranslator,
  type RankedCandidate,
  type RetrievalConfiguration,
  type RetrievalDependencies,
  type RetrievalTrace
} from '@rag/retrieval';
import type { Language, RetrievalFilters } from '@rag/shared';
import { completeGroups, mean, METRIC_NAMES, questionMetrics, type GapIsBlank, type MetricName, type QuestionMetrics, type RetrievedChunk } from './metrics.ts';
import type { DocumentText, QuestionKind, ResolvedQuestion } from './questions.ts';
import { quantile } from './stats.ts';

// The evaluation harness (architecture.md, Section 10). It imports the production retrieval and
// context assembly and does not reimplement them: Recall@budget reads the chunk list that
// assembleContext returns, with the language preference the chat uses (the "context" rule of
// Section 6.5), so the list is the context the deployed chat would build. The evidence gate is off
// for every retrieval run, and the harness asserts it. Every run passes the snapshot date as the date
// of the question, so the validity filter sees the corpus as the annotator saw it.

// The time of each branch of the question's own retrieval, from the trace (retrieve.ts), so that
// the latency of BM25 alone can be reported apart from the dense call the gate needs (Section 6.2);
// translateMs is the translation call of the cross-lingual query, null when it did not run
export interface BranchTimings {
  bm25Ms: number;
  denseMs: number;
  rerankMs: number;
  retrievalMs: number;
  translateMs: number | null;
}

export interface SystemRun {
  ranked: RetrievedChunk[];
  // The chunks the context assembler returned, in rank order
  context: RetrievedChunk[];
  latencyMs: number;
  timings?: BranchTimings;
  bestSimilarity: number | null;
  bestRerankScore: number | null;
  crossLingual?: CrossLingualRecord;
}

export interface SystemUnderTest {
  run(question: ResolvedQuestion): Promise<SystemRun>;
}

export interface RunOptions {
  // Must be false: the gate is a generation-side decision measured separately (Section 10.3)
  evidenceGate: boolean;
  gapIsBlank?: GapIsBlank;
  // The language of every document version a marked unit lies in, by SHA-256; without it the
  // strata and the language of the hit are not recorded
  documentLanguage?: ReadonlyMap<string, Language>;
}

// The language stratum of an answerable question (evaluation method, section 1): the answer lies in both
// language versions, or in one only; a question whose answer lies only in the other language than
// its own is other-language-only
export type Stratum = 'both-language' | 'one-language';

// The language of a hit relative to the question: the complete groups retrieved lie in the
// question's language, in the other one, or some in each; null when no complete group is retrieved
export type HitLanguage = 'same' | 'other' | 'both' | null;

// The language of the hit is read in the context list of Recall@budget and in the first five
// ranked chunks of Recall@5
export const HIT_LANGUAGE_K = 5;

export interface LanguageRecord {
  stratum: Stratum;
  otherLanguageOnly: boolean;
  hitLanguage: { budget: HitLanguage; at5: HitLanguage };
}

export interface CrossLingualRecord {
  // The translated query, null when the translation equalled the question (a failed or empty
  // translation fails the run instead, after its retries)
  query: string | null;
  language: Language;
  translateMs: number;
  error: string | null;
  // The endpoint that served the translation, as the response named it; null when it named none
  servedBy: string | null;
}

// The languages of the document versions of each group's units
function groupLanguages(question: ResolvedQuestion, documentLanguage: ReadonlyMap<string, Language>): Language[][] {
  return question.spanGroups.map(group =>
    group.map(span => {
      const language = documentLanguage.get(span.document);
      if (!language) throw new Error(`no language is known for document version ${span.document} of question ${question.id}`);
      return language;
    })
  );
}

function hitLanguage(groups: readonly Language[][], complete: readonly number[], language: Language): HitLanguage {
  if (complete.length === 0) return null;
  const found = new Set(complete.flatMap(i => groups[i]!).map(l => (l === language ? 'same' : 'other')));
  return found.size === 2 ? 'both' : ([...found][0] as 'same' | 'other');
}

export function languageRecord(
  question: ResolvedQuestion,
  ranked: readonly RetrievedChunk[],
  context: readonly RetrievedChunk[],
  documentLanguage: ReadonlyMap<string, Language>,
  gapIsBlank?: GapIsBlank
): LanguageRecord {
  const groups = groupLanguages(question, documentLanguage);
  const all = new Set(groups.flat());
  return {
    stratum: all.has('hu') && all.has('en') ? 'both-language' : 'one-language',
    otherLanguageOnly: all.size > 0 && !all.has(question.language),
    hitLanguage: {
      budget: hitLanguage(groups, completeGroups(question.spanGroups, context, gapIsBlank), question.language),
      at5: hitLanguage(groups, completeGroups(question.spanGroups, ranked.slice(0, HIT_LANGUAGE_K), gapIsBlank), question.language)
    }
  };
}

export interface QuestionResult {
  questionId: string;
  set: ResolvedQuestion['set'];
  pairId: string | null;
  language: ResolvedQuestion['language'];
  kind: QuestionKind | null;
  split: ResolvedQuestion['split'] | null;
  // Null for refusal and personal-form questions, which carry no retrieval metrics
  metrics: QuestionMetrics | null;
  rankedChunkIds: string[];
  contextChunkIds: string[];
  latencyMs: number;
  // Absent in the results of runs recorded before the timings were kept
  timings?: BranchTimings;
  // The scores the evidence gate reads, kept for calibration and for the refusal check
  bestSimilarity: number | null;
  bestRerankScore: number | null;
  unlocatedUnits: number;
  // Null for questions without metrics and for runs without document languages
  languages: LanguageRecord | null;
  // The chat's cross-lingual query, when the run used it
  crossLingual?: CrossLingualRecord;
}

export async function runEvaluation(questions: readonly ResolvedQuestion[], system: SystemUnderTest, options: RunOptions): Promise<QuestionResult[]> {
  if (options.evidenceGate !== false) throw new Error('the evidence gate must be off for every retrieval run (architecture.md, Section 10.3)');
  const results: QuestionResult[] = [];
  // One question after another, so latencies are not measured under self-made contention
  for (const question of questions) {
    if (question.set === 'personal') continue;
    const run = await system.run(question);
    const scored = question.set === 'answerable';
    results.push({
      questionId: question.id,
      set: question.set,
      pairId: question.pairId,
      language: question.language,
      kind: question.kind,
      split: question.split ?? null,
      metrics: scored ? questionMetrics(question.spanGroups, run.ranked, run.context, options.gapIsBlank) : null,
      rankedChunkIds: run.ranked.map(chunk => chunk.chunkId),
      contextChunkIds: run.context.map(chunk => chunk.chunkId),
      latencyMs: run.latencyMs,
      ...(run.timings && { timings: run.timings }),
      bestSimilarity: run.bestSimilarity,
      bestRerankScore: run.bestRerankScore,
      unlocatedUnits: question.unlocated.length,
      languages: scored && options.documentLanguage ? languageRecord(question, run.ranked, run.context, options.documentLanguage, options.gapIsBlank) : null,
      ...(run.crossLingual && { crossLingual: run.crossLingual })
    });
  }
  return results;
}

// Joins two chunk bodies separated only by blanks in the normalised document text
export function gapIsBlankIn(texts: ReadonlyMap<string, DocumentText>): GapIsBlank {
  return (document, from, to) => {
    const text = texts.get(document)?.text;
    return text !== undefined && /^\s*$/u.test(text.slice(from, to));
  };
}

export interface ContextChunkWithHash extends ContextChunk {
  // SHA-256 of the document version, the address of the question set
  contentHash: string;
}

export interface RetrievalSystemOptions {
  configuration: RetrievalConfiguration;
  dependencies: RetrievalDependencies;
  // Reads the ranked chunks with their provenance (loadContextChunks of the db package)
  loadChunks: (chunkIds: readonly string[]) => Promise<ContextChunkWithHash[]>;
  contextBudget: number;
  // ISO date of the corpus snapshot, passed as the date of every question
  snapshotDate: string;
  filters?: Omit<RetrievalFilters, 'date'>;
  now?: () => number;
  // Attempts per question of a reranked run, and the pause before the first retry (doubled after
  // each further one)
  rerankAttempts?: number;
  rerankBackoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  // Called before each retry, so the run summary can record it
  onRerankRetry?: (retry: RerankRetry) => void;
  // The chat's cross-lingual query (retrieval package, cross-lingual.ts) for the questions in the
  // listed languages, with the translator the chat builds from the generator; off when absent
  crossLingual?: { translate: EvaluationTranslator; from: readonly Language[] };
  // Attempts per question of a failed translation, with the same pauses as the reranker's
  translationAttempts?: number;
  onTranslationRetry?: (retry: TranslationRetry) => void;
  // The language preference of the context assembler; the chat's "context" rule unless a caller
  // asks otherwise (the manifest records it, and compare refuses runs that differ in it)
  languagePreference?: LanguagePreference;
}

export type LanguagePreference = NonNullable<AssembleOptions['languagePreference']>;
// The rule of the deployed chat (apps/web/lib/chat/retrieval.ts, chatRetrievalOptions)
export const CHAT_LANGUAGE_PREFERENCE: LanguagePreference = 'context';

// A translation with the endpoint that served it (packages/generation, createServedQueryTranslator)
export interface TranslationResult {
  text: string | null;
  servedBy: string | null;
}
export type EvaluationTranslator = (query: string, from: Language, to: Language) => Promise<TranslationResult>;

export interface RerankRetry {
  questionId: string;
  // The attempt that fell back, counted from 1
  attempt: number;
  reason: string;
}

// A translation that failed or came back empty, retried like a reranker call
export type TranslationRetry = RerankRetry;

export const RERANK_ATTEMPTS = 4;
export const RERANK_BACKOFF_MS = 2000;
export const TRANSLATION_ATTEMPTS = 4;

// One retrieval of a question: the ranked candidates, the loaded chunks, the context list and the
// trace, by the plain production path or by the chat's cross-lingual query
interface Attempt {
  ranked: RankedCandidate[];
  chunks: ContextChunkWithHash[];
  contextIds: string[];
  trace: RetrievalTrace;
  // Why reranking fell back, in the question's own retrieval or in that of its translation
  fallback: string | undefined;
  // Why the translation failed; null when it ran or was off
  translationError: string | null;
}

// Every ranked chunk must be read back from the chunk table: the loader skips an id it does not
// find, and a run must never score a list the index ranked but the table shortened
function assertLoaded(questionId: string, ranked: readonly RankedCandidate[], loaded: ReadonlySet<string>): void {
  const missing = ranked.map(candidate => candidate.chunkId).filter(id => !loaded.has(id));
  if (missing.length > 0) {
    throw new Error(
      `${missing.length} of the ${ranked.length} ranked chunks of question ${questionId} are not in the chunk table (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', ...' : ''}): the index build and the chunk table disagree`
    );
  }
}

// The production retrieval function and context assembler, as the system the harness measures.
// Production retrieval falls back to the fused order when the reranker fails (Section 3.5); a
// reranked run must never score that order as reranked, so the question is retried after a pause
// and the run fails when every attempt fell back. The latency is that of the attempt that counted.
// With the cross-lingual option the question goes through the chat's cross-lingual query, which
// retrieves the question and its translation and fuses the two lists; the latency then includes the
// translation call. The chat keeps the question's own retrieval when the translation fails; a run
// with the translation on must never score that list as translated, so a failed or empty
// translation is retried like the reranker and fails the run when every attempt failed.
export function retrievalSystem(options: RetrievalSystemOptions): SystemUnderTest {
  const now = options.now ?? (() => performance.now());
  const rerankAttempts = options.rerankAttempts ?? RERANK_ATTEMPTS;
  const translationAttempts = options.translationAttempts ?? TRANSLATION_ATTEMPTS;
  const backoff = options.rerankBackoffMs ?? RERANK_BACKOFF_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(done => setTimeout(done, ms)));
  const languagePreference = options.languagePreference ?? CHAT_LANGUAGE_PREFERENCE;

  const plain = async (request: Parameters<typeof retrieve>[0], question: ResolvedQuestion): Promise<Attempt> => {
    const { ranked, trace } = await retrieve(request, options.configuration, options.dependencies);
    const chunks = await options.loadChunks(ranked.map(candidate => candidate.chunkId));
    assertLoaded(question.id, ranked, new Set(chunks.map(chunk => chunk.chunkId)));
    const context = assembleContext(chunks, { budget: options.contextBudget, language: question.language, languagePreference });
    return { ranked, chunks, contextIds: context.rankedChunkIds, trace, fallback: trace.rerankFallback, translationError: null };
  };
  const crossLingual = async (request: Parameters<typeof retrieve>[0], question: ResolvedQuestion, translate: QueryTranslator): Promise<Attempt> => {
    // The chunks are read once and kept, so the context list can be mapped back to its document versions
    const loaded = new Map<string, ContextChunkWithHash>();
    const result = await retrieveContextCrossLingual(request, options.configuration, options.dependencies, {
      budget: options.contextBudget,
      languagePreference,
      translate,
      loadChunks: async ids => {
        const chunks = await options.loadChunks(ids);
        for (const chunk of chunks) loaded.set(chunk.chunkId, chunk);
        return chunks;
      },
      ...(options.now && { now: options.now })
    });
    assertLoaded(question.id, result.ranked, new Set(loaded.keys()));
    const chunks = result.ranked.map(candidate => loaded.get(candidate.chunkId)!);
    return {
      ranked: result.ranked,
      chunks,
      contextIds: result.context.rankedChunkIds,
      trace: result.trace,
      fallback: result.trace.rerankFallback ?? result.crossLingual.rerankFallback,
      translationError: result.crossLingual.error
    };
  };

  return {
    async run(question) {
      const request = { query: question.question, language: question.language, filters: { ...options.filters, date: options.snapshotDate } };
      const translator = options.crossLingual && options.crossLingual.from.includes(question.language) ? options.crossLingual.translate : null;
      // The endpoint that served the translation of the current attempt; an empty translation is a
      // failure here, so that it is retried rather than scored as the question's own retrieval
      let served: string | null = null;
      const translate: QueryTranslator | null =
        translator &&
        (async (query, from, to) => {
          const { text, servedBy } = await translator(query, from, to);
          served = servedBy;
          if (text === null) throw new Error('the translation was empty');
          return text;
        });
      const once = () => {
        served = null;
        return translate ? crossLingual(request, question, translate) : plain(request, question);
      };
      let started = now();
      let result = await once();
      const failures = { rerank: 0, translation: 0 };
      for (let retry = 1; ; retry++) {
        if (result.translationError !== null) {
          failures.translation++;
          if (failures.translation >= translationAttempts) {
            throw new Error(`the translation failed on question ${question.id} in ${translationAttempts} attempts (last: ${result.translationError}); a run with the translation on never scores the question's own retrieval alone`);
          }
          options.onTranslationRetry?.({ questionId: question.id, attempt: failures.translation, reason: result.translationError });
        } else if (options.configuration.reranking && result.fallback !== undefined) {
          failures.rerank++;
          if (failures.rerank >= rerankAttempts) throw new Error(`reranking failed on question ${question.id} in ${rerankAttempts} attempts (last: ${result.fallback}); a reranked run never scores the fused order`);
          options.onRerankRetry?.({ questionId: question.id, attempt: failures.rerank, reason: result.fallback });
        } else {
          break;
        }
        await sleep(backoff * 2 ** (retry - 1));
        started = now();
        result = await once();
      }
      const latencyMs = now() - started;
      const toRetrieved = (chunk: ContextChunkWithHash): RetrievedChunk => ({ chunkId: chunk.chunkId, document: chunk.contentHash, bodyStart: chunk.bodyStart, bodyEnd: chunk.bodyEnd });
      const byId = new Map(result.chunks.map(chunk => [chunk.chunkId, chunk]));
      const trace = result.trace.crossLingual;
      const { bm25Ms, denseMs, rerankMs, totalMs } = result.trace.timings;
      return {
        ranked: result.chunks.map(toRetrieved),
        context: result.contextIds.map(id => toRetrieved(byId.get(id)!)),
        latencyMs,
        timings: { bm25Ms, denseMs, rerankMs, retrievalMs: totalMs, translateMs: trace ? trace.translateMs : null },
        bestSimilarity: result.trace.bestSimilarity,
        bestRerankScore: result.trace.bestRerankScore,
        ...(trace && { crossLingual: { query: trace.query, language: trace.language, translateMs: trace.translateMs, error: trace.error, servedBy: served } })
      };
    }
  };
}

export interface LatencySummary {
  median: number;
  q1: number;
  q3: number;
  p95: number;
}

export interface RunSummary {
  answerable: number;
  refusal: number;
  means: Record<MetricName, number>;
  // The descriptive breakdown by primary kind of chapter 9.2
  byKind: Partial<Record<QuestionKind, { count: number; means: Record<MetricName, number> }>>;
  // The breakdown by language stratum, with the other-language-only questions apart, and the
  // language of the hits; empty and null when the run recorded no document languages
  byStratum: Partial<Record<Stratum | 'other-language-only', { count: number; means: Record<MetricName, number> }>>;
  // The breakdown by the language of the question (evaluation method, section 4: RQ2, RQ3 and the
  // translation contrast are read per language)
  byLanguage: Partial<Record<Language, { count: number; means: Record<MetricName, number> }>>;
  hitLanguage: { budget: HitLanguageCounts; at5: HitLanguageCounts } | null;
  latency: LatencySummary;
  // The branch times of the question's own retrieval over every question that recorded them; null
  // without them. They do not overlap: the BM25 search is synchronous and ends before the dense
  // branch (query embedding and search) starts, and reranking follows both (retrieve.ts)
  branchLatency: { bm25: LatencySummary; dense: LatencySummary; rerank: LatencySummary; translate: LatencySummary | null } | null;
  // The questions of the cross-lingual query whose translation equalled the question
  // (retrieveContextCrossLingual then fuses no second list, so the question is retrieved by its own
  // query alone), of the translated questions; null when no question went through the translation
  identicalTranslations: { identical: number; translated: number } | null;
}

export function latencySummary(values: readonly number[]): LatencySummary {
  const sorted = [...values].sort((x, y) => x - y);
  return { median: quantile(sorted, 0.5), q1: quantile(sorted, 0.25), q3: quantile(sorted, 0.75), p95: quantile(sorted, 0.95) };
}

export interface HitLanguageCounts {
  same: number;
  other: number;
  both: number;
  none: number;
}

function countHits(values: readonly HitLanguage[]): HitLanguageCounts {
  const counts = { same: 0, other: 0, both: 0, none: 0 };
  for (const value of values) counts[value ?? 'none']++;
  return counts;
}

function metricMeans(results: readonly QuestionResult[]): Record<MetricName, number> {
  return Object.fromEntries(METRIC_NAMES.map(name => [name, mean(results.map(r => r.metrics![name]))])) as Record<MetricName, number>;
}

export function summarise(results: readonly QuestionResult[]): RunSummary {
  const answerable = results.filter(r => r.metrics !== null);
  const byKind: RunSummary['byKind'] = {};
  for (const kind of [...new Set(answerable.map(r => r.kind))].filter((k): k is QuestionKind => k !== null).sort()) {
    const ofKind = answerable.filter(r => r.kind === kind);
    byKind[kind] = { count: ofKind.length, means: metricMeans(ofKind) };
  }
  const byStratum: RunSummary['byStratum'] = {};
  const recorded = answerable.filter(r => r.languages !== null);
  const strata: Array<[keyof RunSummary['byStratum'], (r: QuestionResult) => boolean]> = [
    ['both-language', r => r.languages!.stratum === 'both-language'],
    ['one-language', r => r.languages!.stratum === 'one-language'],
    ['other-language-only', r => r.languages!.otherLanguageOnly]
  ];
  for (const [name, member] of strata) {
    const members = recorded.filter(member);
    if (members.length > 0) byStratum[name] = { count: members.length, means: metricMeans(members) };
  }
  const byLanguage: RunSummary['byLanguage'] = {};
  for (const language of ['hu', 'en'] as const) {
    const members = answerable.filter(r => r.language === language);
    if (members.length > 0) byLanguage[language] = { count: members.length, means: metricMeans(members) };
  }
  const timed = results.flatMap(r => (r.timings ? [r.timings] : []));
  const translated = timed.flatMap(t => (t.translateMs === null ? [] : [t.translateMs]));
  const crossLingual = results.flatMap(r => (r.crossLingual ? [r.crossLingual] : []));
  return {
    answerable: answerable.length,
    refusal: results.filter(r => r.set === 'refusal').length,
    means: metricMeans(answerable),
    byKind,
    byStratum,
    byLanguage,
    hitLanguage: recorded.length > 0 ? { budget: countHits(recorded.map(r => r.languages!.hitLanguage.budget)), at5: countHits(recorded.map(r => r.languages!.hitLanguage.at5)) } : null,
    latency: latencySummary(results.map(r => r.latencyMs)),
    branchLatency:
      timed.length > 0
        ? {
            bm25: latencySummary(timed.map(t => t.bm25Ms)),
            dense: latencySummary(timed.map(t => t.denseMs)),
            rerank: latencySummary(timed.map(t => t.rerankMs)),
            translate: translated.length > 0 ? latencySummary(translated) : null
          }
        : null,
    identicalTranslations: crossLingual.length > 0 ? { identical: crossLingual.filter(c => c.query === null && c.error === null).length, translated: crossLingual.length } : null
  };
}
