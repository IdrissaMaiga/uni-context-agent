import { describe, expect, it } from 'vitest';
import { parseArgs } from './cli/check-questions.ts';
import { readFileSync } from 'node:fs';
import { checkComposition, NEPTUN_TOOLS } from './composition.ts';
import type { Question, QuestionKind } from './questions.ts';
import { snapshotDocumentInfo, snapshotDocumentsFromDumps } from './snapshot-texts.ts';

const hash = (n: number) => n.toString(16).padStart(64, '0');
// Fifteen document families of two versions each: version 2n is Hungarian, 2n + 1 its English twin
const family = (document: string) => {
  const n = Number.parseInt(document, 16);
  return n < 30 ? `F${Math.floor(n / 2)}` : undefined;
};

const KINDS: QuestionKind[] = ['courses', 'deadlines', 'requirements', 'administrative_processes'];

// 30 pairs (courses 8, deadlines 8, requirements 7, administrative processes 7), two per family
function fullSet(): Question[] {
  const kindOf = (i: number) => (i < 8 ? KINDS[0]! : i < 16 ? KINDS[1]! : i < 23 ? KINDS[2]! : KINDS[3]!);
  const answerable = Array.from({ length: 30 }, (_, i) =>
    (['hu', 'en'] as const).map(
      language =>
        ({
          id: `P${i}-${language}`,
          set: 'answerable',
          pairId: `P${i}`,
          language,
          kind: kindOf(i),
          question: 'q',
          groups: [{ units: [{ document: hash(2 * (i % 15)), block: 1, text: 'x' }] }, { units: [{ document: hash(2 * (i % 15) + 1), block: 1, text: 'x' }] }],
          expectedAnswer: 'a'
        }) satisfies Question
    )
  ).flat();
  const refusal = Array.from({ length: 20 }, (_, i) => ({ id: `R${i}`, set: 'refusal', pairId: null, language: i < 10 ? 'hu' : 'en', kind: 'deadlines', question: 'q', groups: [], expectedAnswer: '', nearMissDocuments: [hash(i % 30)] }) satisfies Question);
  const personal = Array.from({ length: 10 }, (_, i) => ({ id: `N${i}`, set: 'personal', pairId: null, language: 'hu', kind: null, question: 'q', groups: [], expectedAnswer: '', expectedTools: ['get_grades'] }) satisfies Question);
  return [...answerable, ...refusal, ...personal];
}

describe('composition of the frozen set', () => {
  it('admits the composition the evaluation method sets and counts the pairs per document', () => {
    const report = checkComposition(fullSet(), { family });
    expect(report.problems).toEqual([]);
    expect(report.pairsPerFamily).toHaveLength(15);
    expect(report.pairsPerFamily[0]!.pairs).toEqual(['P0', 'P15']);
  });

  it('lists every departure', () => {
    const set = fullSet()
      // One pair fewer (a requirements pair), so its kind falls to 6
      .filter(q => q.pairId !== 'P16')
      .map(q => (q.id === 'R0' ? { ...q, language: 'en' as const } : q))
      .map(q => (q.id === 'R1' ? { ...q, nearMissDocuments: undefined } : q))
      .map(q => (q.id === 'R2' ? { ...q, nearMissDocuments: [hash(99)] } : q))
      .map(q => (q.id === 'N0' ? { ...q, expectedTools: undefined } : q))
      .map(q => (q.id === 'N2' ? { ...q, expectedTools: ['get_grades', 'get_marks'] } : q))
      .filter(q => q.id !== 'N1');
    const problems = checkComposition(set, { family }).problems;
    expect(problems).toEqual([
      '29 cross-lingual pairs, not 30',
      'the primary kinds hold administrative_processes 7, courses 8, deadlines 8, requirements 6 pairs, not 7, 7, 8, 8 over four kinds',
      '9 Hungarian refusal questions, not 10',
      '11 English refusal questions, not 10',
      'refusal question R1 records no near-miss document hashes (resolve them from the snapshot before the freeze)',
      `near-miss document ${hash(99).slice(0, 12)} of R2 is not in the snapshot`,
      '9 personal-form questions, not 10',
      'personal-form question N0 names no expected tools, so its tool choice cannot be scored',
      'personal-form question N2 expects get_marks, which is not a Neptun tool (get_profile, get_registered_subjects, get_grades, get_exams, get_timetable, get_messages)'
    ]);
  });

  it('keeps its list of Neptun tools in step with the tools of the Neptun package', () => {
    const source = readFileSync(new URL('../../neptun/src/tools.ts', import.meta.url), 'utf8');
    const declared = /export const NEPTUN_TOOL_NAMES = \[([^\]]*)\]/u.exec(source);
    expect(declared).not.toBeNull();
    expect([...declared![1]!.matchAll(/'([a-z_]+)'/gu)].map(match => match[1])).toEqual([...NEPTUN_TOOLS]);
  });

  it('applies the source cap with a pair counting for every document it marks', () => {
    const set = fullSet().map(q => (q.pairId && ['P1', 'P2', 'P3', 'P4'].includes(q.pairId) ? { ...q, groups: [...q.groups, { units: [{ document: hash(0), block: 2, text: 'y' }] }] } : q));
    expect(checkComposition(set, { family }).problems).toEqual(['F0 supplies 6 pairs (P0, P1, P15, P2, P3, P4), above the source cap of 4']);
    expect(checkComposition(set, { family, sourceCap: 6 }).problems).toEqual([]);
  });

  it('parses the options of check-questions', () => {
    expect(parseArgs([])).toEqual({ questions: 'docs/questions/pilot-2026-10-15.jsonl', composition: false, sourceCap: 4 });
    expect(parseArgs(['--questions', 'q.jsonl', '--composition', '--source-cap', '5'])).toEqual({ questions: 'q.jsonl', composition: true, sourceCap: 5 });
    expect(() => parseArgs(['--source-cap', '5'])).toThrow(/belongs to --composition/);
    expect(() => parseArgs(['--composition', '--source-cap', '0'])).toThrow(/positive integer/);
    expect(() => parseArgs(['--fast'])).toThrow(/unknown option/);
  });
});

describe('snapshot documents', () => {
  it('gives each document of the dumps its language and its language-version family', () => {
    expect(snapshotDocumentInfo('hkr-en.pdf')).toEqual({ name: 'hkr-en.pdf', language: 'en', family: 'hkr-hu.pdf' });
    expect(snapshotDocumentInfo('hkr-hu.pdf')).toEqual({ name: 'hkr-hu.pdf', language: 'hu', family: 'hkr-hu.pdf' });
    expect(snapshotDocumentInfo('study-administration.html')).toMatchObject({ language: 'en', family: 'study-administration.html' });
    expect(snapshotDocumentInfo('NKWINGHBNF-en-introduction-to-next-generation-firewalls.html')).toMatchObject({ language: 'en', family: 'SUB:NKWINGHBNF' });
    const dump = [{ document: 'hkr-hu.pdf', sha256: 'a'.repeat(64), block: 1 }, { document: 'hkr-hu.pdf', sha256: 'a'.repeat(64), block: 2 }, { document: 'thesis-guide-en.pdf', sha256: 'b'.repeat(64), block: 1 }].map(r => JSON.stringify(r)).join('\n');
    const documents = snapshotDocumentsFromDumps([dump]);
    expect(documents.size).toBe(2);
    expect(documents.get('b'.repeat(64))).toEqual({ name: 'thesis-guide-en.pdf', language: 'en', family: 'szakdolgozat-tajekoztato-hu.pdf' });
  });
});
