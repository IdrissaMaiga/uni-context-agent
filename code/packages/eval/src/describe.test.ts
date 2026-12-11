import { describe, expect, it } from 'vitest';
import { DOC_EN, DOC_HU, DUMP, question } from './__fixtures__/questions.ts';
import { describeSet, descriptionMarkdown, heldBySingleChunk, stemOverlap, type ChunkSpan } from './describe.ts';
import { documentTextsFromDump, resolveQuestion } from './questions.ts';

const texts = documentTextsFromDump(DUMP);
const documents = new Map([
  [DOC_HU, { language: 'hu' as const, family: 'hkr' }],
  [DOC_EN, { language: 'en' as const, family: 'hkr' }]
]);
const questions = [question(), question({ id: 'SQ3-en', language: 'en', question: 'How many times can I attempt an exam in the same exam period?' })].map(q => resolveQuestion(q, texts));
const hu = texts.get(DOC_HU)!;
const sentence = questions[0]!.spanGroups[0]![0]!;

describe('descriptive measures of the question set', () => {
  it('measures the share of the question stems found in the answer units, best group first', () => {
    expect(stemOverlap('exam period', 'en', [[{ text: 'The exam period begins in December.', language: 'en' }]])).toBe(1);
    expect(stemOverlap('exam period fee', 'en', [[{ text: 'The exam period begins.', language: 'en' }], [{ text: 'No fee.', language: 'en' }]])).toBeCloseTo(2 / 3, 12);
    expect(stemOverlap('exam period', 'en', [[{ text: 'vizsgaidőszak', language: 'hu' }]])).toBe(0);
    expect(stemOverlap('the', 'en', [[{ text: 'the', language: 'en' }]])).toBe(0);
  });

  it('tells whether one chunk body holds a marked unit', () => {
    const chunk = (bodyStart: number, bodyEnd: number): ChunkSpan => ({ document: DOC_HU, bodyStart, bodyEnd, tokenCount: 10 });
    expect(heldBySingleChunk(sentence, [chunk(sentence.start, sentence.end)])).toBe(true);
    expect(heldBySingleChunk(sentence, [chunk(sentence.start, sentence.start + 10), chunk(sentence.start + 10, sentence.end)])).toBe(false);
    expect(heldBySingleChunk(sentence, [{ ...chunk(0, 1000), document: DOC_EN }])).toBe(false);
  });

  it('describes the source cap, the documents per question, the stem overlap and the chunk configurations', () => {
    const cut = hu.offsets[1]! + 40;
    const chunks = new Map<string, ChunkSpan[]>([
      ['fixed-64', [{ document: DOC_HU, bodyStart: hu.offsets[1]!, bodyEnd: cut, tokenCount: 64 }, { document: DOC_HU, bodyStart: cut + 1, bodyEnd: hu.text.length, tokenCount: 60 }, { document: DOC_EN, bodyStart: 0, bodyEnd: 200, tokenCount: 50 }]],
      ['structure-512', [{ document: DOC_HU, bodyStart: 0, bodyEnd: hu.text.length, tokenCount: 120 }, { document: DOC_EN, bodyStart: 0, bodyEnd: 200, tokenCount: 100 }]]
    ]);
    const d = describeSet({ questions, documents, sourceCap: 4, contextBudget: 3000, chunks });
    expect(d.questions).toEqual({ answerable: 2, pairs: 1, refusal: 0, personal: 0 });
    expect(d.sourceCap).toEqual({ cap: 4, scope: 'all', distinctDocuments: 1, largest: 1, pairsPerFamily: [{ family: 'hkr', pairs: ['SQ3'] }] });
    expect(d.documentsPerQuestion).toMatchObject({ median: 2, max: 2, multiDocument: 2 });
    expect(d.documentsPerQuestion.perQuestion[0]).toEqual({ questionId: 'SQ3-hu', documents: 2, families: 1 });
    expect(d.stemOverlap.perQuestion.map(o => o.sameLanguage)).toEqual([true, true]);
    expect(d.stemOverlap.median).toBeGreaterThan(0);
    const [fixed, structure] = d.configurations;
    // The Hungarian sentence is cut by the fixed-size chunks, in both questions
    expect(fixed).toMatchObject({ configuration: 'fixed-64', chunks: 3, medianTokens: 60, chunksPerBudget: 50, units: 4 });
    expect(fixed!.unitsWithoutSingleChunk).toHaveLength(2);
    expect(structure).toMatchObject({ medianTokens: 110, chunksPerBudget: 27, unitsWithoutSingleChunk: [] });
    const markdown = descriptionMarkdown('q.jsonl', d);
    expect(markdown).toContain('| fixed-64 | 3 | 60 | 50 | 2 of 4 |');
    expect(markdown).toContain('The pairs rest on 1 distinct documents');
    expect(markdown).toContain('The question file has no split, so every pair is counted');
    // With a split, the cap is read over the evaluation pairs only
    const development = describeSet({ questions: questions.map(q => ({ ...q, split: 'development' as const })), documents, sourceCap: 4, contextBudget: 3000, chunks: new Map() });
    expect(development.sourceCap).toEqual({ cap: 4, scope: 'evaluation', distinctDocuments: 0, largest: 0, pairsPerFamily: [] });
    const evaluation = describeSet({ questions: questions.map(q => ({ ...q, split: 'evaluation' as const })), documents, sourceCap: 4, contextBudget: 3000, chunks: new Map() });
    expect(evaluation.sourceCap).toMatchObject({ scope: 'evaluation', distinctDocuments: 1, largest: 1 });
    expect(descriptionMarkdown('q.jsonl', evaluation)).toContain('The evaluation pairs rest on 1 distinct documents');
    expect(descriptionMarkdown('q.jsonl', describeSet({ questions, documents, sourceCap: 4, contextBudget: 3000, chunks: new Map() }))).toContain('Not measured: the chunk spans need the database.');
  });

  it('refuses a marked unit outside the snapshot', () => {
    expect(() => describeSet({ questions, documents: new Map([[DOC_HU, documents.get(DOC_HU)!]]), sourceCap: 4, contextBudget: 3000, chunks: new Map() })).toThrow(/not in the snapshot/);
  });
});
