import type { Language, RetrievalFilters } from '@rag/shared';
import { quantile, seededRandom } from '../stats.ts';

// Measures and criteria of the storage acceptance test (docs/storage-test.md). The thresholds were
// written down on Thu 15 Oct 2026, before the test runs on Mon 19 Oct, and are not changed after it.

export const TEST_DATE = '2026-10-19';
export const TEST_SEED = 20261019;

// The thresholds of the criteria; the keys are the criterion ids of docs/storage-test.md
export const THRESHOLDS = {
  // Rebuild cost
  R1_chunkingSeconds: 300,
  R2_loadSeconds: 600,
  R3_hnswRebuildSeconds: 300,
  R4_embeddingUsd: 0.05,
  R4_embeddingMinutes: 45,
  // Lexical index files
  B1_buildSeconds: 60,
  B2_loadSeconds: 5,
  B3_fileMegabytes: 50,
  // Filtered-query behaviour
  F1_meanRecall: 0.95,
  F1_minRecall: 0.8,
  // Latency (milliseconds, 95th percentile)
  L1_denseServerP95Ms: 50,
  L2_bm25P95Ms: 50,
  // Backup and restore
  K1_backupRestoreSeconds: 300
} as const;

// USD per million input tokens on the pinned endpoint (docs/architecture.md, Section 5.5)
export const PRICE_PER_MILLION_TOKENS: Readonly<Record<string, number>> = {
  e5_large: 0.01,
  bge_m3: 0.01,
  qwen3_4b: 0.02
};

// Measured throughput of multilingual-e5-large in the model check of 2 Oct, one request at a time
export const E5_TOKENS_PER_SECOND = 560;

export interface NamedFilters {
  name: string;
  filters: RetrievalFilters;
}

// The filter sets every test query runs with. The dense branch adds the language of each of its two
// searches; the narrow sets (calendar, regulation) are where a post-filtered index would return too few.
export function filterSets(programme: string): NamedFilters[] {
  return [
    { name: 'none', filters: {} },
    { name: 'date', filters: { date: TEST_DATE } },
    { name: 'programme+date', filters: { programme, date: TEST_DATE } },
    { name: 'regulation+date', filters: { documentTypes: ['regulation'], date: TEST_DATE } },
    { name: 'subject+curriculum+programme', filters: { documentTypes: ['subject_sheet', 'curriculum'], programme } },
    { name: 'calendar+date', filters: { documentTypes: ['calendar'], date: TEST_DATE } }
  ];
}

export interface TestQuery {
  id: string;
  text: string;
  language: Language;
  // The chunk the query was cut from
  sourceChunk: string;
}

export const QUERY_WORDS = 12;

// Test queries cut from the corpus itself, so that no question of the evaluation set is used: the
// first words of the bodies of chunks drawn with the seeded generator, without repetition.
export function sampleQueries(chunks: ReadonlyArray<{ id: string; text: string; language: Language }>, count: number, seed: number = TEST_SEED): TestQuery[] {
  const random = seededRandom(seed);
  const eligible = chunks.filter(chunk => chunk.text.split(/\s+/u).filter(Boolean).length >= QUERY_WORDS);
  const pool = [...eligible].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const picked: TestQuery[] = [];
  while (picked.length < count && pool.length > 0) {
    const [chunk] = pool.splice(Math.floor(random() * pool.length), 1);
    const text = chunk!.text.split(/\s+/u).filter(Boolean).slice(0, QUERY_WORDS).join(' ');
    picked.push({ id: `q${String(picked.length + 1).padStart(2, '0')}`, text, language: chunk!.language, sourceChunk: chunk!.id });
  }
  return picked;
}

// A random unit vector from the seeded generator (Box-Muller), the dry run's stand-in for an embedding
export function randomUnitVector(dimensions: number, random: () => number): number[] {
  const vector: number[] = [];
  while (vector.length < dimensions) {
    const u = Math.max(random(), Number.MIN_VALUE);
    const v = random();
    const r = Math.sqrt(-2 * Math.log(u));
    vector.push(r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v));
  }
  return normalise(vector.slice(0, dimensions));
}

export function normalise(vector: readonly number[]): number[] {
  const length = Math.hypot(...vector);
  if (length === 0) throw new Error('cannot normalise a zero vector');
  return vector.map(x => x / length);
}

// The dry run's query vector: the vector of the chunk the query was cut from, moved by noise, so the
// query lies near the data as a real query does, rather than in empty space
export function nearbyVector(base: readonly number[], noise: number, random: () => number): number[] {
  const offset = randomUnitVector(base.length, random);
  return normalise(base.map((x, i) => x + noise * offset[i]!));
}

// Recall of an approximate list against the exact list of the same query: the share of the exact
// ids that the approximate list holds. An empty exact list (nothing passes the filters) is a recall of 1.
export function recallAgainst(approximate: readonly string[], exact: readonly string[]): number {
  if (exact.length === 0) return 1;
  const found = new Set(approximate);
  return exact.filter(id => found.has(id)).length / exact.length;
}

export function sameList(x: readonly string[], y: readonly string[]): boolean {
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

export interface Distribution {
  n: number;
  mean: number;
  p50: number;
  p95: number;
  max: number;
}

export function distribution(values: readonly number[]): Distribution {
  const sorted = [...values].sort((x, y) => x - y);
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return {
    n: sorted.length,
    mean: round(sorted.reduce((sum, x) => sum + x, 0) / (sorted.length || 1)),
    p50: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    max: round(sorted[sorted.length - 1] ?? Number.NaN)
  };
}

export interface CostEstimate {
  tokens: number;
  usd: number;
  minutes: number;
}

// The cost and time of embedding a number of input tokens with an embedding configuration
export function embeddingCost(tokens: number, configuration: string, tokensPerSecond: number = E5_TOKENS_PER_SECOND): CostEstimate {
  const price = PRICE_PER_MILLION_TOKENS[configuration];
  if (price === undefined) throw new Error(`no price recorded for embedding configuration "${configuration}"`);
  return { tokens, usd: (tokens / 1_000_000) * price, minutes: tokens / tokensPerSecond / 60 };
}

export type Outcome = 'pass' | 'fail' | 'not run';

export interface CriterionResult {
  id: string;
  title: string;
  measured: string;
  threshold: string;
  outcome: Outcome;
}

export function criterion(id: string, title: string, measured: string, threshold: string, pass: boolean | null): CriterionResult {
  return { id, title, measured, threshold, outcome: pass === null ? 'not run' : pass ? 'pass' : 'fail' };
}

// pgvector with the BM25 files is accepted when no criterion fails; a criterion that did not run
// (the embedding cost in a dry run) leaves the decision open
export function verdict(results: readonly CriterionResult[]): 'accepted' | 'rejected' | 'open' {
  if (results.some(result => result.outcome === 'fail')) return 'rejected';
  if (results.some(result => result.outcome === 'not run')) return 'open';
  return 'accepted';
}
