import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  bestExpectedRank,
  classifyStage,
  contextCoverage,
  crossLingualOnly,
  gradeWithoutJudge,
  judgeUserMessage,
  loadProbes,
  parseJudgeVerdict,
  parseProbes,
  probeOutcome,
  probeSpanGroups,
  probeSummaryLine,
  type Probe,
  type ProbeResult
} from './answer-probe.ts';
import { documentTextsFromDump } from './questions.ts';
import { loadSnapshotTexts, snapshotAvailable } from './snapshot-texts.ts';

// The answer probe's own logic: the probe file, the coverage of the expected source, the outcome,
// the grades that need no judge, the parsing of the judge's verdict and the stage of a failure

const HASH_HU = 'a'.repeat(64);
const HASH_EN = 'b'.repeat(64);
const dump = [
  { sha256: HASH_HU, block: 1, text: 'Egyetem Napja | 2026. november 23.' },
  { sha256: HASH_HU, block: 2, text: 'Vizsgaidőszak | 2026. december 14.' },
  { sha256: HASH_EN, block: 1, text: 'The exam period begins on 14 December.' }
]
  .map(record => JSON.stringify(record))
  .join('\n');
const texts = documentTextsFromDump(dump);

const probe = (overrides: Partial<Probe> = {}): Probe => ({
  id: 'P1',
  group: 'probe',
  language: 'en',
  docType: 'calendar',
  traits: ['cross_lingual'],
  answerable: true,
  question: 'When is the University Day?',
  expectedAnswer: '23 November 2026.',
  groups: [{ units: [{ document: HASH_HU, block: 1, text: 'Egyetem Napja | 2026. november 23.' }] }],
  ...overrides
});

describe('answer probe', () => {
  it('parses the probe file and refuses duplicates and units on an unanswerable probe', () => {
    const line = JSON.stringify(probe());
    expect(parseProbes(`${line}\n\n`)).toHaveLength(1);
    expect(() => parseProbes(`${line}\n${line}`)).toThrow(/appears twice/);
    expect(() => parseProbes(JSON.stringify(probe({ answerable: false })))).toThrow(/line 1/);
  });

  it('finds the expected source in the context by the span rule and by the normalised text', () => {
    const { spanGroups, unlocated } = probeSpanGroups(probe(), texts);
    expect(unlocated).toEqual([]);
    const span = spanGroups[0]![0]!;
    const covering = { chunkId: 'c1', document: HASH_HU, bodyStart: 0, bodyEnd: span.end, text: 'Egyetem Napja | 2026. november 23.' };
    expect(contextCoverage(probe(), spanGroups, [covering])).toEqual({ spanRecall: 1, substring: true, inContext: true });
    const other = { chunkId: 'c2', document: HASH_HU, bodyStart: span.end + 1, bodyEnd: span.end + 30, text: 'Vizsgaidőszak | 2026. december 14.' };
    expect(contextCoverage(probe(), spanGroups, [other])).toEqual({ spanRecall: 0, substring: false, inContext: false });
    // A copy of the text in another chunk counts by the substring check alone
    const copy = { ...other, text: 'EGYETEM NAPJA |  2026. november 23.' };
    expect(contextCoverage(probe(), spanGroups, [copy]).inContext).toBe(true);
    expect(bestExpectedRank(spanGroups, [{ ...other, rank: 1 }, { ...covering, rank: 9 }])).toBe(9);
    expect(bestExpectedRank(spanGroups, [{ ...other, rank: 1 }])).toBeNull();
  });

  it('tells the not-found answer, a refusal of the model and a replaced answer apart', () => {
    expect(probeOutcome({ outcome: 'answer', replaced: null, provider: 'p' })).toBe('answer');
    expect(probeOutcome({ outcome: 'not_found', replaced: null, provider: null })).toBe('not_found');
    expect(probeOutcome({ outcome: 'not_found', replaced: 'not_found', provider: 'p' })).toBe('refusal');
    expect(probeOutcome({ outcome: 'not_found', replaced: null, provider: 'p' })).toBe('refusal');
    expect(probeOutcome({ outcome: 'not_found', replaced: 'ungrounded', provider: 'p' })).toBe('replaced');
    expect(probeOutcome({ outcome: 'error', replaced: null, provider: 'p' })).toBe('error');
  });

  it('grades a declined answer without the judge', () => {
    expect(gradeWithoutJudge({ answerable: true }, 'not_found')).toBe('wrongly_refused');
    expect(gradeWithoutJudge({ answerable: false }, 'refusal')).toBe('correctly_refused');
    expect(gradeWithoutJudge({ answerable: true }, 'answer')).toBeNull();
  });

  it('reads the judge verdict leniently and marks anything else unparsed', () => {
    expect(parseJudgeVerdict('```json\n{"grade": "Partially correct", "reason": "Misses the end date."}\n```')).toEqual({ grade: 'partially_correct', reason: 'Misses the end date.' });
    expect(parseJudgeVerdict('{"grade":"wrong"}')).toEqual({ grade: 'wrong', reason: '' });
    expect(parseJudgeVerdict('The answer is fine.').grade).toBe('unparsed');
    expect(parseJudgeVerdict('{"grade":"great"}').grade).toBe('unparsed');
    expect(judgeUserMessage(probe({ answerable: false, groups: [] }), 'x')).toContain('(the documents do not contain an answer)');
  });

  it('assigns each failure to its stage', () => {
    const base = { answerable: true, outcome: 'answer' as const, inContext: true, crossLingualOnly: false };
    expect(classifyStage({ ...base, grade: 'correct' })).toBe('ok');
    expect(classifyStage({ ...base, grade: 'wrong' })).toBe('generation_error');
    expect(classifyStage({ ...base, grade: 'partially_correct' })).toBe('generation_error');
    expect(classifyStage({ ...base, grade: 'wrongly_refused', outcome: 'refusal' })).toBe('gate_or_refusal_error');
    expect(classifyStage({ ...base, grade: 'wrongly_refused', outcome: 'not_found' })).toBe('gate_or_refusal_error');
    expect(classifyStage({ ...base, grade: 'wrongly_refused', outcome: 'refusal', inContext: false })).toBe('retrieval_miss');
    expect(classifyStage({ ...base, grade: 'wrong', inContext: false, crossLingualOnly: true })).toBe('cross_lingual_miss');
    expect(classifyStage({ ...base, answerable: false, grade: 'wrong' })).toBe('generation_error');
    expect(classifyStage({ ...base, answerable: false, grade: 'correctly_refused', outcome: 'not_found' })).toBe('ok');
    expect(classifyStage({ ...base, grade: 'wrongly_refused', outcome: 'error' })).toBe('error');
  });

  it('calls a miss cross-lingual only when every source document is in the other language', () => {
    const languages = new Map([
      [HASH_HU, 'hu' as const],
      [HASH_EN, 'en' as const]
    ]);
    expect(crossLingualOnly(probe(), languages)).toBe(true);
    const both = probe({ groups: [...probe().groups, { units: [{ document: HASH_EN, block: 1, text: 'The exam period begins on 14 December.' }] }] });
    expect(crossLingualOnly(both, languages)).toBe(false);
    expect(crossLingualOnly(probe({ language: 'hu' }), languages)).toBe(false);
  });

  it('summarises a run in one line', () => {
    const result = { stage: 'ok', judge: { grade: 'correct' }, generation: { usd: 0.001 } } as unknown as ProbeResult;
    const failed = { stage: 'cross_lingual_miss', judge: { grade: 'wrongly_refused', usd: 0.0001 }, generation: { usd: 0.001 } } as unknown as ProbeResult;
    const line = probeSummaryLine('baseline', [{ ...result, judge: { ...result.judge, usd: 0 } } as ProbeResult, failed]);
    expect(line).toContain('1/2 ok');
    expect(line).toContain('cross-lingual 1');
    expect(line).toContain('USD 0.0021');
  });
});

// The probe file of 19 October against the frozen snapshot; skipped where the local dumps are absent
const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PROBES = resolve(CODE_ROOT, 'docs/probes/answer-probes-2026-10-19.jsonl');

describe.skipIf(!(existsSync(PROBES) && snapshotAvailable(CODE_ROOT)))('probe file of 19 October', () => {
  it('holds 44 probes, half in each language, two of them follow-ups, and the 14 pilot questions, with every unit located', () => {
    const probes = loadProbes(PROBES);
    const own = probes.filter(p => p.group === 'probe');
    expect(own).toHaveLength(44);
    expect(own.filter(p => p.history !== undefined).map(p => p.id)).toEqual(['F1', 'F2']);
    expect(own.filter(p => p.language === 'hu')).toHaveLength(22);
    expect(own.filter(p => !p.answerable)).toHaveLength(6);
    expect(probes.filter(p => p.group === 'pilot')).toHaveLength(14);
    const snapshot = loadSnapshotTexts(CODE_ROOT);
    for (const p of probes) expect(probeSpanGroups(p, snapshot.texts).unlocated, p.id).toEqual([]);
  });
});
