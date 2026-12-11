import { describe, expect, it } from 'vitest';
import { parseSplitArgs, splitFileContent } from './cli/split.ts';
import type { Question, QuestionKind } from './questions.ts';
import { applySplit, combinations, drawSplit, type DocumentInfo } from './split.ts';

// A question set of the shape of the frozen one: 30 pairs (12 answered in both languages, 18 in one)
// with the primary kinds of the drafts (courses 8, deadlines 8, requirements 7, administrative
// processes 7), and 20 refusal questions whose near-miss documents are those of the drafts
const hash = (name: string) => [...name].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').padEnd(64, '0').slice(0, 64);
const documents = new Map<string, DocumentInfo>();
const document = (name: string, language: 'hu' | 'en', family = name.replace(/-(hu|en)$/u, '')) => {
  documents.set(hash(name), { language, family });
  return hash(name);
};

const KINDS: QuestionKind[] = ['courses', 'deadlines', 'requirements', 'administrative_processes'];
const TWO_LANGUAGE = new Set(['SQ3', 'SQ4', 'SQ5', 'P22', 'P23', 'P24', 'P25', 'P26', 'P27', 'P28', 'P29', 'P30']);
const PAIRS = ['SQ1', 'SQ2', 'SQ3', 'SQ4', 'SQ5', ...Array.from({ length: 25 }, (_, i) => `P${String(i + 6).padStart(2, '0')}`)];
const KIND_OF: Record<string, QuestionKind> = Object.fromEntries(
  (
    [
      ['courses', ['SQ2', 'P06', 'P07', 'P08', 'P09', 'P10', 'P11', 'P12']],
      ['deadlines', ['SQ1', 'P15', 'P16', 'P17', 'P18', 'P19', 'P25', 'P29']],
      ['requirements', ['SQ3', 'P13', 'P14', 'P22', 'P23', 'P26', 'P27']],
      ['administrative_processes', ['SQ4', 'SQ5', 'P20', 'P21', 'P24', 'P28', 'P30']]
    ] as const
  ).flatMap(([kind, ids]) => ids.map(id => [id, kind]))
);

function pairQuestions(id: string, i: number, shared?: { document: string; block: number }, kinds: Record<string, QuestionKind> = KIND_OF): Question[] {
  const kind = kinds[id]!;
  const groups = [{ units: [shared ?? { document: document(`doc${i}-hu`, 'hu'), block: 1, text: 'x' }].map(u => ({ ...u, text: 'x' })) }];
  if (TWO_LANGUAGE.has(id)) groups.push({ units: [{ document: document(`doc${i}-en`, 'en'), block: 1, text: 'x' }] });
  return (['hu', 'en'] as const).map(language => ({ id: `${id}-${language}`, set: 'answerable', pairId: id, language, kind, question: 'q', groups, expectedAnswer: 'a' }));
}

const NEAR_MISS: Array<[string, 'hu' | 'en', string[]]> = [
  ['R01', 'hu', ['S03', 'S04']],
  ['R02', 'en', ['S05', 'S06', 'S08']],
  ['R03', 'hu', ['S10', 'S11']],
  ['R04', 'en', ['S05', 'S06', 'S07']],
  ['R05', 'hu', ['S04']],
  ['R06', 'hu', ['S10']],
  ['R07', 'hu', ['S01', 'S02', 'S14']],
  ['R08', 'hu', ['S05', 'S06', 'S01']],
  ['R09', 'hu', ['NKWING-hu', 'NKWING-en']],
  ['R10', 'hu', ['S01', 'S05', 'NBXSS1']],
  ['R11', 'hu', ['S10', 'S03']],
  ['R12', 'hu', ['S14']],
  ['R13', 'en', ['S10', 'S11']],
  ['R14', 'en', ['S10', 'S11', 'S13']],
  ['R15', 'en', ['S08', 'S09', 'S05']],
  ['R16', 'en', ['S05', 'S06']],
  ['R17', 'en', ['S01', 'S02', 'S03', 'S08']],
  ['R18', 'en', ['NKXOR1', 'S01']],
  ['R19', 'en', ['NSWDP2']],
  ['R20', 'en', ['S10', 'S11']]
];
// The language versions of one document share a family: S01/S02, S08/S09, S10/S11 and the subject page
const FAMILY: Record<string, string> = { S02: 'S01', S09: 'S08', S11: 'S10' };
const refusalDocument = (name: string) => document(name, name.endsWith('-en') || ['S02', 'S09', 'S11', 'S13'].includes(name) ? 'en' : 'hu', FAMILY[name] ?? name.replace(/-(hu|en)$/u, ''));

function questionSet(options: { nearMiss?: Array<[string, 'hu' | 'en', string[]]>; sharedUnit?: boolean; kinds?: Record<string, QuestionKind> } = {}): Question[] {
  const sq1Unit = { document: document('doc0-hu', 'hu'), block: 1 };
  const answerable = PAIRS.flatMap((id, i) => pairQuestions(id, i, options.sharedUnit && id === 'P07' ? sq1Unit : undefined, options.kinds));
  const refusal: Question[] = (options.nearMiss ?? NEAR_MISS).map(([id, language, docs]) => ({
    id,
    set: 'refusal',
    pairId: null,
    language,
    kind: 'deadlines',
    question: 'q',
    groups: [],
    expectedAnswer: '',
    nearMissDocuments: docs.map(refusalDocument)
  }));
  return [...answerable, ...refusal];
}

describe('split draw', () => {
  it('places the pilot questions in the development split as far as the language quota allows', () => {
    for (const seed of [1, 2, 3, 20261105]) {
      const draw = drawSplit(questionSet(), documents, seed);
      expect(draw.development.pairs).toHaveLength(6);
      expect(draw.development.pairs).toEqual(expect.arrayContaining(['SQ1', 'SQ2']));
      expect(draw.development.pairs.filter(id => ['SQ3', 'SQ4', 'SQ5'].includes(id))).toHaveLength(2);
      expect(draw.evaluation.pairs.filter(id => ['SQ3', 'SQ4', 'SQ5'].includes(id))).toHaveLength(1);
      expect(draw.strata.evaluation).toEqual({ 'both-language': 10, 'one-language': 14 });
      expect(Object.keys(draw.kinds.development).sort()).toEqual([...KINDS].sort());
      expect(draw.development.refusal).toEqual(expect.arrayContaining(['R01', 'R02', 'R03', 'R04']));
      expect(draw.development.refusal).toHaveLength(10);
      const language = new Map(NEAR_MISS.map(([id, l]) => [id, l]));
      expect(draw.development.refusal.filter(id => language.get(id) === 'hu')).toHaveLength(5);
      expect(draw.evaluation.refusal).toHaveLength(10);
    }
  });

  it('leaves six evaluation pairs of every primary kind, which keeps SQ3 in the development split and draws between SQ4 and SQ5', () => {
    const seen = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 20261105]) {
      const draw = drawSplit(questionSet(), documents, seed);
      expect(draw.kinds.evaluation).toEqual({ courses: 6, deadlines: 6, requirements: 6, administrative_processes: 6 });
      expect(draw.kinds.development).toEqual({ courses: 2, deadlines: 2, requirements: 1, administrative_processes: 1 });
      expect(draw.development.pairs).toContain('SQ3');
      expect(draw.development.pairs.filter(id => id === 'SQ4' || id === 'SQ5')).toHaveLength(1);
      seen.add(draw.development.pairs.filter(id => id === 'SQ4' || id === 'SQ5')[0]!);
    }
    expect(seen).toEqual(new Set(['SQ4', 'SQ5']));
  });

  it('says which rule failed when no development set balances the kinds', () => {
    // With every courses pair moved to requirements no draw can leave six of each kind
    const kinds = Object.fromEntries(Object.entries(KIND_OF).map(([id, kind]) => [id, kind === 'courses' && id !== 'SQ2' ? ('requirements' as const) : kind]));
    expect(() => drawSplit(questionSet({ kinds }), documents, 1)).toThrow(/kind balance \(6 evaluation pairs of every kind; the set holds administrative_processes 7, courses 1, deadlines 8, requirements 14\).*turned away: \d+ by the kind coverage, \d+ by the kind balance, 0 by the language quota, 0 by the unit separation/);
  });

  it('is reproducible from its seed and varies with it', () => {
    const set = questionSet();
    expect(drawSplit(set, documents, 7)).toEqual(drawSplit(set, documents, 7));
    const seen = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seed => drawSplit(set, documents, seed).development.pairs.join(' ')));
    expect(seen.size).toBeGreaterThan(1);
  });

  it('keeps a marked unit out of both splits: a pair sharing a unit with a development pair stays in the development split', () => {
    const draw = drawSplit(questionSet({ sharedUnit: true }), documents, 3);
    expect(draw.development.pairs).toContain('P07');
  });

  it('takes the least overlap of near-miss documents when no draw keeps the refusal questions apart, and records it', () => {
    // The drafts share documents across nearly all refusal questions, so no draw is disjoint
    const draw = drawSplit(questionSet(), documents, 1);
    expect(draw.refusalRule.applied).toBe('least-overlap');
    expect(draw.refusalRule.overlapping.length).toBeGreaterThan(0);
    expect(draw.refusalRule.overlapping.every(id => draw.evaluation.refusal.includes(id))).toBe(true);
  });

  it('keeps the refusal questions apart when a draw can', () => {
    const apart: Array<[string, 'hu' | 'en', string[]]> = NEAR_MISS.map(([id, language], i) => [id, language, [i < 4 ? 'S01' : `own${i}`]]);
    const draw = drawSplit(questionSet({ nearMiss: apart }), documents, 1);
    expect(draw.refusalRule).toEqual({ applied: 'disjoint', overlapping: [] });
  });

  it('refuses a set without the pilot questions or without near-miss documents', () => {
    const set = questionSet();
    expect(() => drawSplit(set.filter(q => q.pairId !== 'SQ4'), documents, 1)).toThrow(/pilot pair SQ4 is not in the question set/);
    expect(() => drawSplit(set.filter(q => q.id !== 'R02'), documents, 1)).toThrow(/0 of the pilot refusal candidates RC2 \/ R02/);
    expect(() => drawSplit(set.map(q => (q.id === 'R07' ? { ...q, nearMissDocuments: [] } : q)), documents, 1)).toThrow(/R07 records no near-miss documents/);
    expect(() => drawSplit(set, new Map(), 1)).toThrow(/is not registered/);
  });

  it('writes the split into every question, pairs together, and keeps the order and fields of the file', () => {
    const set = questionSet();
    const draw = drawSplit(set, documents, 2);
    const split = applySplit(set, draw);
    for (const pair of PAIRS) expect(new Set(split.filter(q => q.pairId === pair).map(q => q.split)).size).toBe(1);
    expect(split.filter(q => q.split === 'development')).toHaveLength(22);
    const source = set.map(q => JSON.stringify({ ...q, split: undefined })).join('\r\n');
    const lines = splitFileContent(source, split).trim().split('\n');
    expect(lines).toHaveLength(set.length);
    expect(Object.keys(JSON.parse(lines[0]!) as object).slice(0, 3)).toEqual(['id', 'set', 'pairId']);
    expect((JSON.parse(lines[0]!) as Question).split).toBe(split[0]!.split);
  });

  it('enumerates subsets and parses its arguments', () => {
    expect(combinations(['a', 'b', 'c'], 2)).toEqual([
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c']
    ]);
    expect(parseSplitArgs(['--questions', 'q.jsonl', '--seed', '42', '--out', 'f.jsonl'])).toEqual({ questions: 'q.jsonl', seed: 42, out: 'f.jsonl' });
    expect(() => parseSplitArgs(['--questions', 'q.jsonl', '--out', 'f.jsonl'])).toThrow(/--seed is required/);
    expect(() => parseSplitArgs(['--questions', 'q', '--seed', 'x', '--out', 'f.jsonl'])).toThrow(/non-negative integer/);
    expect(() => parseSplitArgs(['--questions', 'q', '--seed', '1', '--out', 'f.json'])).toThrow(/\.jsonl/);
  });
});
