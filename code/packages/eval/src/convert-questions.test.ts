import { describe, expect, it } from 'vitest';
import { DOC_EN, DOC_HU, question } from './__fixtures__/questions.ts';
import { outDecision, parseConvertArgs } from './cli/convert-questions.ts';
import { convertQuestionSet, documentResolver, draftDate, parseDocumentTable, questionSetContent, unitText } from './convert-questions.ts';
import { parseQuestionSet } from './questions.ts';
import { snapshotDocumentInfo } from './snapshot-texts.ts';

const SUBJECT = 'c'.repeat(64);

// The drafts in the format of docs/question-drafts.md, cut to one pair and two refusal questions
const DRAFTS = [
  '# Evaluation question set: drafts',
  '',
  '## 3. Record format and document versions',
  '',
  '| Id | Dump document | Version |',
  '|---|---|---|',
  `| S01 | hkr-hu.pdf | ${DOC_HU.slice(0, 12)} |`,
  `| S02 | hkr-en.pdf | ${DOC_EN.slice(0, 12)} |`,
  '',
  '## 4. Answerable pairs',
  '',
  '### P06',
  '',
  '- Primary kind: requirements',
  '- P06-HU (answerable, pair P06, HU, requirements): Hányszor vizsgázhatok?',
  '- P06-EN (answerable, pair P06, EN, requirements): How many times can I sit an exam?',
  '- Marked units:',
  '  - Unit: S01 | p. 83, 48. § (7) | block 2 | group A | "A hallgató | maximum két alkalommal"',
  '  - Unit: S02 | p. 50, 48. § (7) | block 1 | group B | "A student can attempt to take an exam a maximum of two times per subject during the same exam period."',
  '- Strata: both language versions.',
  '- Expected answer: At most twice in one exam period.',
  '- Validity: undated rule.',
  '- Author: draft; date: Fri 16 Oct 2026.',
  '',
  '## 5. Refusal questions',
  '',
  '### R01',
  '',
  '- Set: refusal; Language: HU',
  '- Topic kind: deadlines',
  '- Question: Mennyi a vizsgadíj? (RC1)',
  '- Near-miss documents: S01, S02',
  '- Author: draft (RC1 of 7 Oct); date: Fri 16 Oct 2026.',
  '',
  '### R05',
  '',
  '- Set: refusal; Language: EN',
  '- Topic kind: courses',
  '- Question: Who teaches Deep Learning II?',
  '- Near-miss documents: SUB:NSWDP2HBNF-hu',
  '- Trap: the subject page names no teacher.',
  '- Author: draft; date: Fri 16 Oct 2026.',
  '',
  '## 6. Points recorded at the check'
].join('\n');

const QUESTION_SET = ['**SQ3, requirements (PDF, answer in both languages)**', '', `- HU: ${question().question}`, '- EN: How many times can I attempt the exam of one subject in the same exam period?', '', '- RC1 (HU, deadlines): Mennyi a vizsgadíj? The fee table has no such row.'].join('\n');

const PILOT = [
  { ...question(), split: 'development', author: 'student', date: '2026-10-15' },
  { ...question({ id: 'SQ3-en', language: 'en', question: 'How many times can I attempt the exam of one subject in the same exam period?' }), split: 'development' },
  { id: 'RC1', set: 'refusal', pairId: null, language: 'hu', kind: 'deadlines', question: 'Mennyi a vizsgadíj?', groups: [], expectedAnswer: 'No answer in the corpus.', split: 'development' }
]
  .map(record => JSON.stringify(record))
  .join('\n');

const documents = new Map([
  [DOC_HU, snapshotDocumentInfo('hkr-hu.pdf')],
  [DOC_EN, snapshotDocumentInfo('hkr-en.pdf')],
  [SUBJECT, snapshotDocumentInfo('NSWDP2HBNF-hu-deep-learning-ii.html')]
]);
const resolve = documentResolver(parseDocumentTable(DRAFTS), documents);
const BLOCKS: Record<string, string> = { [`${DOC_HU}:2`]: 'A hallgató |  |  | maximum két alkalommal |  | ' };

describe('question drafts conversion', () => {
  it('reads dates, the document table and resolves the documents through the dumps', () => {
    expect(draftDate('Fri 16 Oct 2026.')).toBe('2026-10-16');
    expect(draftDate('no date')).toBeNull();
    expect(parseDocumentTable(DRAFTS).get('S02')).toEqual({ name: 'hkr-en.pdf', prefix: DOC_EN.slice(0, 12) });
    expect(resolve('S01')).toBe(DOC_HU);
    expect(resolve('SUB:NSWDP2HBNF-hu')).toBe(SUBJECT);
    expect(resolve('SUB:NSWDP2HBNF-en')).toEqual({ problem: 'subject page SUB:NSWDP2HBNF-en matches 0 documents of the dumps' });
    expect(resolve('S99')).toEqual({ problem: 'S99 is neither in the document table of the drafts nor a subject page' });
    const wrongPrefix = documentResolver(new Map([['S01', { name: 'hkr-hu.pdf', prefix: 'ffffffffffff' }]]), documents);
    expect(wrongPrefix('S01')).toEqual({ problem: `S01 (hkr-hu.pdf) has version ${DOC_HU.slice(0, 12)} in the dumps, not ffffffffffff as the drafts record` });
    expect(documentResolver(new Map(), null)('S01')).toEqual({ problem: 'S01 cannot be resolved: the snapshot dumps are not on this machine' });
  });

  it('replaces a table row quoted without its empty cells by the row of the dump', () => {
    expect(unitText('A hallgató | maximum két alkalommal', BLOCKS[`${DOC_HU}:2`])).toBe('A hallgató |  |  | maximum két alkalommal');
    expect(unitText('A hallgató | két alkalommal', BLOCKS[`${DOC_HU}:2`])).toBe('A hallgató | két alkalommal');
    expect(unitText('maximum két', 'A hallgató maximum két alkalommal')).toBe('maximum két');
    expect(unitText('x | y', undefined)).toBe('x | y');
  });

  it('converts the pilot encoding and the draft records into one question set without a split', () => {
    const { questions, problems } = convertQuestionSet({ drafts: DRAFTS, questionSet: QUESTION_SET, pilot: PILOT, resolve, blockText: (document, block) => BLOCKS[`${document}:${block}`] });
    expect(problems).toEqual([]);
    expect(questions.map(q => q.id)).toEqual(['SQ3-hu', 'SQ3-en', 'P06-hu', 'P06-en', 'RC1', 'R05']);
    expect(questions.every(q => q.split === undefined)).toBe(true);
    const p06 = questions.find(q => q.id === 'P06-en')!;
    expect(p06).toMatchObject({ pairId: 'P06', language: 'en', kind: 'requirements', expectedAnswer: 'At most twice in one exam period.', validityNote: 'undated rule.', author: 'draft', date: '2026-10-16' });
    expect(p06.groups).toEqual([
      { units: [{ document: DOC_HU, block: 2, text: 'A hallgató |  |  | maximum két alkalommal', location: 'S01, p. 83, 48. § (7)' }] },
      { units: [{ document: DOC_EN, block: 1, text: 'A student can attempt to take an exam a maximum of two times per subject during the same exam period.', location: 'S02, p. 50, 48. § (7)' }] }
    ]);
    // The pilot candidate keeps its id and its checked record and gains the near-miss documents
    expect(questions.find(q => q.id === 'RC1')).toMatchObject({ expectedAnswer: 'No answer in the corpus.', nearMissDocuments: [DOC_HU, DOC_EN] });
    expect(questions.find(q => q.id === 'R05')).toMatchObject({ language: 'en', kind: 'courses', expectedAnswer: 'No answer in the corpus. Trap: the subject page names no teacher.', nearMissDocuments: [SUBJECT] });
    // The written file parses as a question set, the fields in the order of the pilot file
    const content = questionSetContent(questions);
    expect(parseQuestionSet(content)).toHaveLength(6);
    expect(Object.keys(JSON.parse(content.split('\n')[4]!) as object)).toEqual(['id', 'set', 'pairId', 'language', 'kind', 'question', 'groups', 'expectedAnswer', 'nearMissDocuments']);
  });

  it('lists what it cannot convert instead of guessing', () => {
    const unresolved = convertQuestionSet({ drafts: DRAFTS.replace('S01, S02', 'S01, S77'), questionSet: QUESTION_SET.replace('Mennyi a vizsgadíj?', 'Mennyi?'), pilot: PILOT, resolve });
    expect(unresolved.problems).toEqual(['pilot question RC1 differs from docs/question-set.md', 'R01 near-miss document: S77 is neither in the document table of the drafts nor a subject page']);
    // Without its near-miss documents the candidate is kept without them, for the composition check to report
    expect(unresolved.questions.find(q => q.id === 'RC1')!.nearMissDocuments).toBeUndefined();
    const broken = convertQuestionSet({ drafts: DRAFTS.replace('- P06-EN (answerable', '- P06-EX (answerable'), questionSet: QUESTION_SET, pilot: PILOT, resolve });
    expect(broken.problems).toContain('P06: 1 question lines, not a Hungarian and an English one');
    expect(broken.problems.some(p => p.startsWith('the converted set does not parse: '))).toBe(true);
    // A record without its kind or expected answer is reported, and no value is filled in for it
    const unfinished = convertQuestionSet({ drafts: DRAFTS.replace('- Primary kind: requirements\n', '').replace('- Expected answer: At most twice in one exam period.\n', ''), questionSet: QUESTION_SET, pilot: PILOT, resolve });
    expect(unfinished.problems).toEqual(expect.arrayContaining(['P06: no primary kind', 'P06: no expected answer', 'P06: its questions are left out of the converted set until the record names its primary kind and expected answer']));
    expect(unfinished.questions.some(q => q.pairId === 'P06')).toBe(false);
  });

  it('writes the file of --out only without any problem', () => {
    expect(outDecision([])).toEqual({ write: true });
    expect(outDecision(['composition: 47 answerable pairs, not 48'])).toEqual({ write: false, reason: '1 problem listed above; resolve every one before the file is written' });
  });

  it('parses its arguments', () => {
    expect(parseConvertArgs(['--dry-run'])).toMatchObject({ dryRun: true, drafts: 'docs/question-drafts.md', pilot: 'docs/questions/pilot-2026-10-15.jsonl' });
    expect(parseConvertArgs(['--out', 'docs/questions/set.jsonl', '--personal', 'p.jsonl'])).toMatchObject({ dryRun: false, out: 'docs/questions/set.jsonl', personal: 'p.jsonl' });
    expect(() => parseConvertArgs([])).toThrow(/either --dry-run or --out/);
    expect(() => parseConvertArgs(['--dry-run', '--out', 'x.jsonl'])).toThrow(/either --dry-run or --out/);
    expect(() => parseConvertArgs(['--out', 'x.json'])).toThrow(/\.jsonl/);
  });
});
