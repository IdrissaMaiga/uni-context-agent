import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  aggregate,
  callsCsv,
  coldStartNote,
  DEFAULT_DEPTH,
  DEFAULT_QUERY_COUNT,
  DEFAULT_REPEATS,
  distribution,
  distributionRow,
  interleavedOrder,
  parseDraftQuestions,
  parseRerankTimingArgs,
  perQueryMarkdown,
  perQueryMedians,
  roundMedians,
  roundsMarkdown,
  selectTimingQueries,
  type CallRecord
} from './rerank-timing.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PILOT = resolve(CODE_ROOT, 'docs/questions/pilot-2026-10-15.jsonl');
const DRAFTS = resolve(CODE_ROOT, 'docs/question-drafts.md');

const pilotLine = (id: string, set: 'answerable' | 'refusal', pairId: string | null, language: 'hu' | 'en', question: string) =>
  JSON.stringify({
    id,
    set,
    pairId,
    language,
    kind: set === 'answerable' ? 'deadlines' : null,
    question,
    groups: set === 'answerable' ? [{ units: [{ document: 'a'.repeat(64), block: 1, text: 'unit' }] }] : [],
    expectedAnswer: '',
    split: 'development'
  });

const pilot = [pilotLine('Q1-hu', 'answerable', 'Q1', 'hu', 'Mikor kezdődik a vizsgaidőszak?'), pilotLine('Q1-en', 'answerable', 'Q1', 'en', 'When does the exam period begin?'), pilotLine('R1', 'refusal', null, 'hu', 'Mikor lesz a 2030-as regisztrációs hét?')].join('\n') + '\n';

const drafts = [
  '# Drafts',
  '',
  '- P06-HU (answerable, pair P06, HU, courses): Az E tanterv szerint kezdtem. Mely tárgyak kellenek?',
  '- P06-EN (answerable, pair P06, EN, courses): I began under the E curriculum. Which subjects are needed?  ',
  '- Marked units:',
  '  - Unit: S07 | p. 1 | block 7 | group A | "row"',
  '- P07-HU (answerable, pair P07, HU, administrative processes): Mit kapok meg érte az F tantervben?',
  '- R05 (refusal, HU, deadlines): Mikor van a 2029-es vizsgaidőszak?',
  ''
].join('\n');

describe('query selection', () => {
  it('reads the answerable draft lines in file order, with the language in lower case and the text trimmed', () => {
    expect(parseDraftQuestions(drafts)).toEqual([
      { id: 'P06-HU', language: 'hu', text: 'Az E tanterv szerint kezdtem. Mely tárgyak kellenek?', source: 'draft', set: 'answerable' },
      { id: 'P06-EN', language: 'en', text: 'I began under the E curriculum. Which subjects are needed?', source: 'draft', set: 'answerable' },
      { id: 'P07-HU', language: 'hu', text: 'Mit kapok meg érte az F tantervben?', source: 'draft', set: 'answerable' }
    ]);
  });

  it('takes the pilot questions first, answerable and refusal, then the drafts up to the count', () => {
    const selected = selectTimingQueries({ pilot, drafts, count: 4 });
    expect(selected.map(q => [q.id, q.source, q.set, q.language])).toEqual([
      ['Q1-hu', 'pilot', 'answerable', 'hu'],
      ['Q1-en', 'pilot', 'answerable', 'en'],
      ['R1', 'pilot', 'refusal', 'hu'],
      ['P06-HU', 'draft', 'answerable', 'hu']
    ]);
    expect(selected[2]!.text).toBe('Mikor lesz a 2030-as regisztrációs hét?');
    expect(selectTimingQueries({ pilot, drafts, count: 2 }).map(q => q.id)).toEqual(['Q1-hu', 'Q1-en']);
    expect(() => selectTimingQueries({ pilot, drafts, count: 7 })).toThrow(/hold only 6/);
  });

  it.skipIf(!existsSync(PILOT) || !existsSync(DRAFTS))('selects the 14 pilot questions and the first six draft texts from the project files', () => {
    const selected = selectTimingQueries({ pilot: readFileSync(PILOT, 'utf8'), drafts: readFileSync(DRAFTS, 'utf8'), count: DEFAULT_QUERY_COUNT });
    expect(selected).toHaveLength(20);
    expect(selected.filter(q => q.source === 'pilot')).toHaveLength(14);
    expect(selected.slice(14).map(q => q.id)).toEqual(['P06-HU', 'P06-EN', 'P07-HU', 'P07-EN', 'P08-HU', 'P08-EN']);
    expect(selected.slice(14).map(q => q.language)).toEqual(['hu', 'en', 'hu', 'en', 'hu', 'en']);
    expect(selected.filter(q => q.set === 'refusal').map(q => q.id)).toEqual(['RC1', 'RC2', 'RC3', 'RC4']);
    expect(selected.every(q => q.text.length > 10)).toBe(true);
  });
});

describe('interleaving', () => {
  it('runs round 1 of every query before round 2', () => {
    expect(interleavedOrder(3, 2)).toEqual([
      { round: 1, query: 0 },
      { round: 1, query: 1 },
      { round: 1, query: 2 },
      { round: 2, query: 0 },
      { round: 2, query: 1 },
      { round: 2, query: 2 }
    ]);
    expect(interleavedOrder(20, 5)).toHaveLength(100);
    expect(interleavedOrder(0, 5)).toEqual([]);
  });
});

const call = (query: string, round: number | null, ms: number, ok = true) => ({ query, round, ms, ok });

describe('aggregation', () => {
  it('gives the median, the interquartile range and p95 by linear interpolation', () => {
    const d = distribution([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(d).toEqual({ n: 10, median: 5.5, q1: 3.25, q3: 7.75, iqr: 4.5, p95: 9.55, min: 1, max: 10 });
    expect(distribution([]).n).toBe(0);
    expect(Number.isNaN(distribution([]).median)).toBe(true);
  });

  it('takes the median of each query over its successful calls, in order of first appearance', () => {
    const calls = [call('b', 1, 300), call('a', 1, 100), call('b', 2, 500), call('a', 2, 900, false), call('b', 3, 400), call('a', 3, 200), call('c', 1, 50, false)];
    const medians = perQueryMedians(calls);
    expect(medians.map(m => m.query)).toEqual(['b', 'a', 'c']);
    expect(medians[0]).toEqual({ query: 'b', median: 400, min: 300, max: 500, calls: 3, failures: 0 });
    expect(medians[1]).toEqual({ query: 'a', median: 150, min: 100, max: 200, calls: 3, failures: 1 });
    expect(medians[2]!.calls).toBe(1);
    expect(medians[2]!.failures).toBe(1);
    expect(Number.isNaN(medians[2]!.median)).toBe(true);
    // The aggregate runs over the queries that have a median
    expect(aggregate(medians)).toEqual({ n: 2, median: 275, q1: 212.5, q3: 337.5, iqr: 125, p95: 387.5, min: 150, max: 400 });
  });

  it('reports the rounds and a cold start when the first round is slower', () => {
    const calls = [call('a', 1, 900), call('b', 1, 1100), call('a', 2, 400), call('b', 2, 500), call('a', 3, 420), call('b', 3, 480, false)];
    const rounds = roundMedians(calls);
    expect(rounds).toEqual([
      { round: 1, median: 1000, calls: 2, failures: 0 },
      { round: 2, median: 450, calls: 2, failures: 0 },
      { round: 3, median: 420, calls: 2, failures: 1 }
    ]);
    const cold = coldStartNote(rounds)!;
    expect(cold.firstRoundMedian).toBe(1000);
    expect(cold.laterRoundsMedian).toBe(435);
    expect(cold.ratio).toBe(2.3);
    expect(cold.note).toMatch(/slower than the later rounds/);
    expect(coldStartNote(roundMedians([call('a', 1, 400), call('a', 2, 410)]))!.note).toMatch(/no slower/);
    expect(coldStartNote(roundMedians([call('a', 1, 300), call('a', 2, 410)]))!.note).toMatch(/faster than/);
    expect(coldStartNote([])).toBeNull();
    expect(coldStartNote(roundMedians([call('a', 1, 400)]))).toBeNull();
    expect(roundMedians([call('a', null, 400)])).toEqual([]);
  });
});

describe('arguments', () => {
  it('takes the defaults and the four options', () => {
    expect(parseRerankTimingArgs([])).toEqual({ queries: DEFAULT_QUERY_COUNT, repeats: DEFAULT_REPEATS, depth: DEFAULT_DEPTH });
    expect(parseRerankTimingArgs(['--queries', '6', '--repeats', '2', '--depth', '5', '--out', 'docs/runs/rerank-timing/test'])).toEqual({ queries: 6, repeats: 2, depth: 5, out: 'docs/runs/rerank-timing/test' });
  });

  it('refuses unknown options, missing values, bad integers and repeats', () => {
    expect(() => parseRerankTimingArgs(['--fast'])).toThrow(/unknown option --fast/);
    expect(() => parseRerankTimingArgs(['extra'])).toThrow(/unexpected argument extra/);
    expect(() => parseRerankTimingArgs(['--queries'])).toThrow(/--queries takes a value/);
    expect(() => parseRerankTimingArgs(['--queries', '--repeats', '2'])).toThrow(/--queries takes a value/);
    expect(() => parseRerankTimingArgs(['--repeats', '0'])).toThrow(/positive integer/);
    expect(() => parseRerankTimingArgs(['--depth', '2.5'])).toThrow(/positive integer/);
    expect(() => parseRerankTimingArgs(['--depth', '5', '--depth', '6'])).toThrow(/given twice/);
  });
});

describe('record files', () => {
  const record: CallRecord = {
    order: 1,
    phase: 'rerank',
    kind: 'rerank',
    round: 1,
    query: 'SQ1-hu',
    language: 'hu',
    startedAt: '2026-10-19T15:00:00.000Z',
    ms: 412.345,
    ok: false,
    timedOut: false,
    error: 'Error: rerank failed: HTTP 429, "slow down"',
    attempts: 6,
    statuses: '429 429 429 429 429 429',
    servedBy: null,
    generationId: null,
    usage: null,
    usd: null,
    documents: 10,
    documentChars: 12345,
    documentTokens: 3210,
    bm25Ms: null,
    denseMs: null,
    rerankMs: null
  };

  it('writes one CSV row per call with the error quoted', () => {
    const csv = callsCsv([record, { ...record, order: 2, ok: true, error: null, attempts: 1, statuses: '200', servedBy: 'Fireworks', generationId: 'gen-1', usd: 0.0004, ms: 350 }]);
    const lines = csv.trimEnd().split('\n');
    expect(lines[0]).toBe('order,phase,kind,round,query,language,started_at,ms,ok,timed_out,error,attempts,statuses,served_by,generation_id,usage,usd,documents,document_chars,document_tokens,bm25_ms,dense_ms,rerank_ms');
    expect(lines[1]).toBe('1,rerank,rerank,1,SQ1-hu,hu,2026-10-19T15:00:00.000Z,412.35,false,false,"Error: rerank failed: HTTP 429, ""slow down""",6,429 429 429 429 429 429,,,,,10,12345,3210,,,');
    expect(lines[2]).toBe('2,rerank,rerank,1,SQ1-hu,hu,2026-10-19T15:00:00.000Z,350,true,false,,1,200,Fireworks,gen-1,,0.0004,10,12345,3210,,,');
  });

  it('renders the tables with whole milliseconds and n/a for a query without a median', () => {
    expect(distributionRow('Rerank call', distribution([401.4, 350, 520.6]))).toBe('| Rerank call | 3 | 401 | 376 to 461 (85) | 509 | 350 | 521 |');
    const rows = perQueryMarkdown([{ query: 'SQ1-hu', language: 'hu', source: 'pilot', documents: 10, documentTokens: 3000, median: Number.NaN, min: Number.NaN, max: Number.NaN, calls: 5, failures: 5 }]);
    expect(rows).toContain('| SQ1-hu | hu | pilot | 10 | 3000 | n/a | n/a | n/a | 5 | 5 |');
    expect(roundsMarkdown([{ round: 1, median: 450.5, calls: 20, failures: 0 }])).toContain('| 1 | 451 | 20 | 0 |');
  });
});
