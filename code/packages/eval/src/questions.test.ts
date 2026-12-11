import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normaliseText } from '@rag/shared';
import { describe, expect, it } from 'vitest';
import { DOC_HU, DUMP, question } from './__fixtures__/questions.ts';
import { documentTextsFromDump, loadQuestionSet, locateUnit, parseQuestionSet, resolveQuestion, type Question } from './questions.ts';

const lines = (...questions: Question[]) => questions.map(q => JSON.stringify(q)).join('\n') + '\n';

describe('question set', () => {
  it('reads one question per line and checks the pairs', () => {
    const set = parseQuestionSet(lines(question(), question({ id: 'SQ3-en', language: 'en' }), question({ id: 'RC1', set: 'refusal', pairId: null, kind: 'deadlines', groups: [] })));
    expect(set.map(q => q.id)).toEqual(['SQ3-hu', 'SQ3-en', 'RC1']);
    expect(() => parseQuestionSet(lines(question(), question({ id: 'SQ3-x' })))).toThrow(/one Hungarian and one English/);
    expect(() => parseQuestionSet(lines(question(), question()))).toThrow(/appears twice/);
    expect(() => parseQuestionSet(lines(question({ split: 'development' }), question({ id: 'SQ3-en', language: 'en', split: 'evaluation' })))).toThrow(/straddles/);
  });

  it('refuses answerable questions without ground truth and refusal questions with it', () => {
    expect(() => parseQuestionSet(lines(question({ groups: [] })))).toThrow(/line 1/);
    expect(() => parseQuestionSet(lines(question({ set: 'refusal', pairId: null })))).toThrow(/only an answerable/);
  });

  it('records the checksum of the frozen file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'questions-')), 'set.jsonl');
    writeFileSync(file, lines(question(), question({ id: 'SQ3-en', language: 'en' })));
    const set = loadQuestionSet(file);
    expect(set.questions).toHaveLength(2);
    expect(set.checksum).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('ground truth spans', () => {
  const texts = documentTextsFromDump(DUMP);

  it('rebuilds the normalised document text of each version from the dump', () => {
    const hu = texts.get(DOC_HU)!;
    expect(hu.text.startsWith('48. § a hallgató')).toBe(true);
    expect(hu.offsets).toEqual([0, '48. §'.length + 1]);
  });

  it('locates a marked sentence inside its block, normalised, and gives its span', () => {
    const unit = { document: DOC_HU, block: 2, text: 'Ez a  második\nmondat.' };
    const span = locateUnit(unit, texts);
    expect(typeof span).toBe('object');
    if (typeof span === 'string') return;
    expect(texts.get(DOC_HU)!.text.slice(span.start, span.end)).toBe(normaliseText(unit.text));
  });

  it('locates a unit outside its recorded block only when the text occurs once, and reports the block', () => {
    expect(locateUnit({ document: DOC_HU, block: 1, text: 'Ez a második mondat.' }, texts)).toMatchObject({ document: DOC_HU, block: 2 });
    const relocated = resolveQuestion(question({ groups: [{ units: [{ document: DOC_HU, block: 1, text: 'Ez a második mondat.' }] }] }), texts);
    expect(relocated.spanGroups).toHaveLength(1);
    expect(relocated.spanGroups[0]![0]).not.toHaveProperty('block');
    expect(relocated.relocated).toEqual([{ unit: { document: DOC_HU, block: 1, text: 'Ez a második mondat.' }, block: 2 }]);

    // The date occurs in blocks 1 and 3; recorded in block 2, it could be either, so it is refused
    const doc = 'd'.repeat(64);
    const repeated = documentTextsFromDump(
      ['Határidő: 2026. szeptember 1.', 'Egyéb szöveg', 'Pótlás határideje: 2026. szeptember 1.'].map((text, i) => JSON.stringify({ sha256: doc, block: i + 1, text })).join('\n')
    );
    expect(locateUnit({ document: doc, block: 2, text: '2026. szeptember 1.' }, repeated)).toMatch(/found 2 times elsewhere/);
    expect(locateUnit({ document: doc, block: 3, text: '2026. szeptember 1.' }, repeated)).toMatchObject({ start: repeated.get(doc)!.offsets[2]! + 'Pótlás határideje: '.length, block: 3 });
  });

  it('lists what it cannot find', () => {
    expect(locateUnit({ document: DOC_HU, block: 2, text: 'Nincs ilyen mondat.' }, texts)).toMatch(/not found/);
    expect(locateUnit({ document: 'c'.repeat(64), block: 1, text: 'x' }, texts)).toMatch(/not in the dump/);
    const resolved = resolveQuestion(
      question({ groups: [{ units: [{ document: DOC_HU, block: 2, text: 'Nincs ilyen mondat.' }] }, ...question().groups] }),
      texts
    );
    expect(resolved.spanGroups).toHaveLength(2);
    expect(resolved.unlocated).toHaveLength(1);
  });

  it('refuses a dump with a missing block', () => {
    expect(() => documentTextsFromDump(JSON.stringify({ sha256: DOC_HU, block: 2, text: 'x' }))).toThrow(/lacks block 1/);
  });
});
