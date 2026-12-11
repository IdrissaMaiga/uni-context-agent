import type { Language } from '@rag/shared';
import { parseQuestionSet } from './questions.ts';
import { toCsv } from './report.ts';
import { quantile } from './stats.ts';

// The pure parts of the reranker timing (cli/rerank-timing.ts; architecture.md, Section 10.3):
// which queries are timed, in what order the repeated calls run, and how the latencies are
// aggregated (per query the median of its repeats, then over queries the median, the interquartile
// range and p95). Nothing here calls a model or the database.

export const DEFAULT_QUERY_COUNT = 20;
export const DEFAULT_REPEATS = 5;
export const DEFAULT_DEPTH = 10;

export interface TimingQuery {
  id: string;
  language: Language;
  text: string;
  // The pilot file holds checked questions; the drafts are unchecked and serve as latency probes only
  source: 'pilot' | 'draft';
  set: 'answerable' | 'refusal' | 'personal';
}

// One answerable question line of docs/question-drafts.md:
// "- P06-HU (answerable, pair P06, HU, courses): <text>"
const DRAFT_LINE = /^- (P\d+-(HU|EN)) \(answerable, pair P\d+, (HU|EN), [a-z ]+\): (.+?)\s*$/u;

// The answerable question texts of the drafts file, in the order of the file
export function parseDraftQuestions(markdown: string): TimingQuery[] {
  const queries: TimingQuery[] = [];
  for (const line of markdown.split(/\r?\n/u)) {
    const match = DRAFT_LINE.exec(line);
    if (!match) continue;
    queries.push({ id: match[1]!, language: match[3]!.toLowerCase() as Language, text: match[4]!, source: 'draft', set: 'answerable' });
  }
  return queries;
}

// The first `count` queries: every question of the pilot file in its order (answerable and refusal),
// then as many answerable draft questions as are needed to reach the count
export function selectTimingQueries(input: { pilot: string; drafts: string; count: number }): TimingQuery[] {
  const pilot: TimingQuery[] = parseQuestionSet(input.pilot).map(q => ({ id: q.id, language: q.language, text: q.question, source: 'pilot', set: q.set }));
  const drafts = parseDraftQuestions(input.drafts);
  const all = [...pilot, ...drafts];
  if (input.count > all.length) throw new Error(`${input.count} queries asked for, but the pilot file and the drafts hold only ${all.length}`);
  const selected = all.slice(0, input.count);
  const ids = new Set<string>();
  for (const query of selected) {
    if (ids.has(query.id)) throw new Error(`query id ${query.id} appears twice`);
    ids.add(query.id);
  }
  return selected;
}

export interface Slot {
  // 1-based round and 0-based query index
  round: number;
  query: number;
}

// Round 1 of every query, then round 2, and so on, so that a drift in provider latency does not
// fall on one query
export function interleavedOrder(queries: number, repeats: number): Slot[] {
  const slots: Slot[] = [];
  for (let round = 1; round <= repeats; round++) for (let query = 0; query < queries; query++) slots.push({ round, query });
  return slots;
}

export interface Distribution {
  n: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  p95: number;
  min: number;
  max: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function distribution(values: readonly number[]): Distribution {
  const sorted = [...values].sort((x, y) => x - y);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  return {
    n: sorted.length,
    median: round2(quantile(sorted, 0.5)),
    q1: round2(q1),
    q3: round2(q3),
    iqr: round2(q3 - q1),
    p95: round2(quantile(sorted, 0.95)),
    min: round2(sorted[0] ?? Number.NaN),
    max: round2(sorted[sorted.length - 1] ?? Number.NaN)
  };
}

export interface TimedCall {
  query: string;
  round: number | null;
  ok: boolean;
  ms: number;
}

export interface QueryMedian {
  query: string;
  // Median over the successful calls of the query; NaN when none succeeded
  median: number;
  min: number;
  max: number;
  calls: number;
  failures: number;
}

// The per-query median of the repeats, in the order the queries first appear; failed calls count
// but carry no latency
export function perQueryMedians(calls: readonly TimedCall[]): QueryMedian[] {
  const order: string[] = [];
  const byQuery = new Map<string, TimedCall[]>();
  for (const call of calls) {
    if (!byQuery.has(call.query)) {
      byQuery.set(call.query, []);
      order.push(call.query);
    }
    byQuery.get(call.query)!.push(call);
  }
  return order.map(query => {
    const own = byQuery.get(query)!;
    const latencies = own.filter(call => call.ok).map(call => call.ms).sort((x, y) => x - y);
    return {
      query,
      median: round2(quantile(latencies, 0.5)),
      min: round2(latencies[0] ?? Number.NaN),
      max: round2(latencies[latencies.length - 1] ?? Number.NaN),
      calls: own.length,
      failures: own.filter(call => !call.ok).length
    };
  });
}

// The aggregate of Section 10.3: over the queries that have a median, the median, the
// interquartile range and p95 of the per-query medians
export function aggregate(medians: readonly QueryMedian[]): Distribution {
  return distribution(medians.filter(m => Number.isFinite(m.median)).map(m => m.median));
}

export interface RoundMedian {
  round: number;
  // Median over the queries of the round's successful calls
  median: number;
  calls: number;
  failures: number;
}

export function roundMedians(calls: readonly TimedCall[]): RoundMedian[] {
  const rounds = [...new Set(calls.flatMap(call => (call.round === null ? [] : [call.round])))].sort((x, y) => x - y);
  return rounds.map(round => {
    const own = calls.filter(call => call.round === round);
    const latencies = own.filter(call => call.ok).map(call => call.ms).sort((x, y) => x - y);
    return { round, median: round2(quantile(latencies, 0.5)), calls: own.length, failures: own.filter(call => !call.ok).length };
  });
}

export interface ColdStart {
  firstRoundMedian: number;
  laterRoundsMedian: number;
  // First round median over the median of the later rounds; above 1 the first round was slower
  ratio: number;
  note: string;
}

// Whether the first round, which holds the first calls of the session, was slower than the rest
export function coldStartNote(rounds: readonly RoundMedian[]): ColdStart | null {
  const first = rounds[0];
  const later = rounds.slice(1).filter(r => Number.isFinite(r.median));
  if (!first || !Number.isFinite(first.median) || later.length === 0) return null;
  const laterMedian = round2(quantile(later.map(r => r.median).sort((x, y) => x - y), 0.5));
  const ratio = round2(first.median / laterMedian);
  const span = `median ${ms(first.median)} ms against ${ms(laterMedian)} ms over rounds 2 to ${rounds.length}`;
  const note =
    ratio > 1.1
      ? `The first round was slower than the later rounds (${span}), so the first calls of the session carry a cold start; the per-query medians absorb it.`
      : ratio < 0.9
        ? `The first round was faster than the later rounds (${span}); no cold start shows in the rounds.`
        : `The first round was no slower than the later rounds (${span}); no cold start shows in the rounds.`;
  return { firstRoundMedian: first.median, laterRoundsMedian: laterMedian, ratio, note };
}

export interface RerankTimingOptions {
  queries: number;
  repeats: number;
  depth: number;
  out?: string;
}

export const USAGE = `usage: pnpm --filter @rag/eval rerank-timing [--queries ${DEFAULT_QUERY_COUNT}] [--repeats ${DEFAULT_REPEATS}] [--depth ${DEFAULT_DEPTH}] [--out docs/runs/rerank-timing/<date>]`;

export function parseRerankTimingArgs(argv: readonly string[]): RerankTimingOptions {
  const ints: Record<string, number> = { '--queries': DEFAULT_QUERY_COUNT, '--repeats': DEFAULT_REPEATS, '--depth': DEFAULT_DEPTH };
  let out: string | undefined;
  const seen = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) throw new Error(`unexpected argument ${arg}\n${USAGE}`);
    if (!(arg in ints) && arg !== '--out') throw new Error(`unknown option ${arg}\n${USAGE}`);
    if (seen.has(arg)) throw new Error(`${arg} is given twice`);
    seen.add(arg);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} takes a value`);
    i++;
    if (arg === '--out') {
      out = value;
      continue;
    }
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new Error(`${arg} takes a positive integer`);
    ints[arg] = n;
  }
  return { queries: ints['--queries']!, repeats: ints['--repeats']!, depth: ints['--depth']!, ...(out !== undefined && { out }) };
}

// One row per call of the session, in the order the calls were made
export interface CallRecord {
  order: number;
  phase: 'candidates' | 'rerank' | 'retrieval';
  kind: 'rerank' | 'retrieval-without' | 'retrieval-with';
  round: number | null;
  query: string;
  language: Language;
  startedAt: string;
  ms: number;
  ok: boolean;
  timedOut: boolean;
  error: string | null;
  // HTTP attempts the adapter made for the rerank call (above 1 when it retried) and their statuses
  attempts: number | null;
  statuses: string | null;
  servedBy: string | null;
  generationId: string | null;
  usage: string | null;
  usd: number | null;
  documents: number | null;
  documentChars: number | null;
  documentTokens: number | null;
  bm25Ms: number | null;
  denseMs: number | null;
  rerankMs: number | null;
}

export const CALL_COLUMNS = [
  'order',
  'phase',
  'kind',
  'round',
  'query',
  'language',
  'started_at',
  'ms',
  'ok',
  'timed_out',
  'error',
  'attempts',
  'statuses',
  'served_by',
  'generation_id',
  'usage',
  'usd',
  'documents',
  'document_chars',
  'document_tokens',
  'bm25_ms',
  'dense_ms',
  'rerank_ms'
] as const;

const optionalMs = (value: number | null) => (value === null ? null : round2(value));

export function callsCsv(calls: readonly CallRecord[]): string {
  return toCsv(
    CALL_COLUMNS,
    calls.map(c => [
      c.order,
      c.phase,
      c.kind,
      c.round,
      c.query,
      c.language,
      c.startedAt,
      round2(c.ms),
      c.ok,
      c.timedOut,
      c.error,
      c.attempts,
      c.statuses,
      c.servedBy,
      c.generationId,
      c.usage,
      c.usd,
      c.documents,
      c.documentChars,
      c.documentTokens,
      optionalMs(c.bm25Ms),
      optionalMs(c.denseMs),
      optionalMs(c.rerankMs)
    ])
  );
}

export const ms = (value: number) => (Number.isFinite(value) ? String(Math.round(value)) : 'n/a');

export const DISTRIBUTION_HEADER = ['| Measurement | Queries | Median (ms) | Interquartile range (ms) | p95 (ms) | Min (ms) | Max (ms) |', '|---|---|---|---|---|---|---|'];

export function distributionRow(label: string, d: Distribution): string {
  return `| ${label} | ${d.n} | ${ms(d.median)} | ${ms(d.q1)} to ${ms(d.q3)} (${ms(d.iqr)}) | ${ms(d.p95)} | ${ms(d.min)} | ${ms(d.max)} |`;
}

export interface PerQueryRow extends QueryMedian {
  language: Language;
  source: TimingQuery['source'];
  documents: number;
  documentTokens: number;
}

export function perQueryMarkdown(rows: readonly PerQueryRow[]): string {
  return [
    '| Query | Language | Source | Documents | XLM-R tokens | Median (ms) | Min (ms) | Max (ms) | Calls | Failures |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map(r => `| ${r.query} | ${r.language} | ${r.source} | ${r.documents} | ${r.documentTokens} | ${ms(r.median)} | ${ms(r.min)} | ${ms(r.max)} | ${r.calls} | ${r.failures} |`),
    ''
  ].join('\n');
}

export function roundsMarkdown(rounds: readonly RoundMedian[]): string {
  return ['| Round | Median over queries (ms) | Calls | Failures |', '|---|---|---|---|', ...rounds.map(r => `| ${r.round} | ${ms(r.median)} | ${r.calls} | ${r.failures} |`), ''].join('\n');
}
