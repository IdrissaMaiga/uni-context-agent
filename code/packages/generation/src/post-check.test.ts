import { describe, expect, it } from 'vitest';
import { block } from './__fixtures__/models.ts';
import { mapCitations, parseCitations } from './citations.ts';
import { isRefusal, notFoundAnswer, REFUSAL_SENTENCE, REFUSAL_SENTENCE_AFTER_NEPTUN } from './not-found.ts';
import { postCheck, type PostCheckInput } from './post-check.ts';

const blocks = [block(1), block(2), block(3)];
const input = (overrides: Partial<PostCheckInput>): PostCheckInput => ({
  text: '',
  language: 'hu',
  blocks,
  toolReturnedRows: false,
  closestSources: [],
  toolsAttached: false,
  ...overrides
});

describe('citations', () => {
  it('reads single, grouped and adjacent block numbers and the Neptun marker', () => {
    expect(parseCitations('A díj 4000 Ft [2]. A határidő október 30. [1, 3][2] és [ 4 ].')).toEqual({ numbers: [2, 1, 3, 4], neptun: false });
    expect(parseCitations('A szobád BC.1.14 [Neptun].')).toEqual({ numbers: [], neptun: true });
    expect(parseCitations('Section [a] and [1a] are not citations').numbers).toEqual([]);
  });

  it('maps numbers to the blocks of the context and keeps the provenance copy', () => {
    const { cited, invalid } = mapCitations([3, 7, 1], blocks);
    expect(cited.map(entry => entry.citation)).toEqual([3, 1]);
    expect(invalid).toEqual([7]);
    expect(cited[0]).toEqual({
      citation: 3,
      chunkId: 'chunk-3',
      documentId: 'doc-3',
      documentVersionId: 'ver-3',
      title: 'Document 3',
      headingPath: ['II. fejezet', '45. §'],
      sectionNumber: '45',
      page: 12,
      url: 'https://uni-obuda.hu/doc-3.pdf',
      validFrom: '2026-09-01',
      validTo: null,
      text: 'Body of block 3.'
    });
  });
});

describe('not-found answer', () => {
  it('names the closest sources and, without tools, offers the Neptun link, in the language of the question', () => {
    const hu = notFoundAnswer('hu', { closestSources: ['TVSZ', 'TVSZ', 'Tanév rendje', 'Tanterv', 'Negyedik'], offerNeptunLink: true });
    expect(hu.startsWith(REFUSAL_SENTENCE.hu)).toBe(true);
    expect(hu).toContain('TVSZ; Tanév rendje; Tanterv.');
    expect(hu).not.toContain('Negyedik');
    expect(hu.endsWith('kapcsold össze a Neptun-fiókodat a profil oldalon, és kérdezz újra.')).toBe(true);
    expect(notFoundAnswer('en', { closestSources: [], offerNeptunLink: false })).toBe(REFUSAL_SENTENCE.en);
  });

  it('recognises a refusal in either language, with white space or text after it', () => {
    expect(isRefusal(`  ${REFUSAL_SENTENCE.en}`)).toBe(true);
    expect(isRefusal(`${REFUSAL_SENTENCE.hu.replace(' ', '\n')} Próbáld a TO-t.`)).toBe(true);
    expect(isRefusal('A díj 4000 Ft [1].')).toBe(false);
    expect(isRefusal(`${REFUSAL_SENTENCE_AFTER_NEPTUN.hu} A témához legközelebb álló források: TVSZ.`)).toBe(true);
  });

  it('names the Neptun data beside the documents once a Neptun tool has answered', () => {
    expect(notFoundAnswer('hu', { closestSources: [], offerNeptunLink: false, neptunRead: true })).toBe(REFUSAL_SENTENCE_AFTER_NEPTUN.hu);
    const en = notFoundAnswer('en', { closestSources: ['Academic calendar'], offerNeptunLink: false, neptunRead: true });
    expect(en).toBe(`${REFUSAL_SENTENCE_AFTER_NEPTUN.en} The closest sources I found are: Academic calendar.`);
    expect(en).toContain('Neptun');
  });
});

describe('post-check', () => {
  it('keeps an answer that cites a valid block, and records a number that names no block', () => {
    const result = postCheck(input({ text: 'A késedelmi díj 4000 Ft [2]. Lásd még [9].' }));
    expect(result).toMatchObject({ outcome: 'answer', text: 'A késedelmi díj 4000 Ft [2]. Lásd még [9].', invalidCitations: [9], neptun: false, review: true });
    expect(result.replaced).toBeUndefined();
    expect(result.cited.map(entry => entry.citation)).toEqual([2]);
  });

  it('keeps a personal answer only when a tool returned rows and the answer carries the marker', () => {
    expect(postCheck(input({ text: 'Az Analízis I. jegyed jó (4) [Neptun].', toolReturnedRows: true, toolsAttached: true }))).toMatchObject({
      outcome: 'answer',
      neptun: true,
      review: false
    });
    // The marker alone, without a tool result behind it, grounds nothing
    const invented = postCheck(input({ text: 'Az Analízis I. jegyed jó (4) [Neptun].', toolReturnedRows: false, toolsAttached: true }));
    expect(invented).toMatchObject({ outcome: 'not_found', replaced: 'ungrounded', review: true });
    // A tool result without the marker in the answer is not grounding either
    expect(postCheck(input({ text: 'Az Analízis I. jegyed jó (4).', toolReturnedRows: true, toolsAttached: true })).replaced).toBe('ungrounded');
    // A tool that answered with no rows grounds a [Neptun] answer: the empty list is the fact
    expect(postCheck(input({ text: 'Neptun lists no exam occasions yet [Neptun].', toolAnswered: true, toolsAttached: true }))).toMatchObject({ outcome: 'answer', neptun: true, review: true });
    // A date or a number on an empty result has nothing to rest on
    expect(postCheck(input({ text: 'The deadline is 15 December [Neptun].', toolAnswered: true, toolsAttached: true }))).toMatchObject({ outcome: 'not_found', replaced: 'ungrounded' });
  });

  it('replaces an answer that rests on nothing with the not-found answer', () => {
    const result = postCheck(input({ text: 'A vizsgadíj 12 000 Ft.', closestSources: ['TVSZ'] }));
    expect(result.outcome).toBe('not_found');
    expect(result.replaced).toBe('ungrounded');
    expect(result.text).toBe(notFoundAnswer('hu', { closestSources: ['TVSZ'], offerNeptunLink: true }));
    expect(result.cited).toEqual([]);
  });

  it('gives a citation into an empty context no weight: with a failed gate the blocks are gone', () => {
    expect(postCheck(input({ text: 'A díj 4000 Ft [1].', blocks: [] })).replaced).toBe('ungrounded');
  });

  it('turns a refusal into the canonical not-found answer, and an empty answer as well', () => {
    const bare = postCheck(input({ text: REFUSAL_SENTENCE.hu, closestSources: ['TVSZ'], toolsAttached: true }));
    expect(bare).toMatchObject({ outcome: 'not_found', replaced: 'not_found', review: false });
    expect(bare.text).toBe(`${REFUSAL_SENTENCE.hu} A témához legközelebb álló források: TVSZ.`);
    // Already canonical: nothing to replace
    expect(postCheck(input({ text: REFUSAL_SENTENCE.en, language: 'en', toolsAttached: true })).replaced).toBeUndefined();
    expect(postCheck(input({ text: '   ' })).replaced).toBe('empty');
  });

  it('writes the refusal after a Neptun read with the sentence that names Neptun', () => {
    // The tool returned rows and the model still refused: the messages hold no such announcement
    const rows = postCheck(input({ text: REFUSAL_SENTENCE.hu, toolReturnedRows: true, toolsAttached: true, neptunLinked: true }));
    expect(rows).toMatchObject({ outcome: 'not_found', replaced: 'not_found', neptun: false, review: false });
    expect(rows.text).toBe(REFUSAL_SENTENCE_AFTER_NEPTUN.hu);
    // The tool answered with no rows
    expect(postCheck(input({ text: REFUSAL_SENTENCE.en, language: 'en', toolAnswered: true, toolsAttached: true })).text).toBe(REFUSAL_SENTENCE_AFTER_NEPTUN.en);
    // A tool that was attached and never ran, or failed, leaves the sentence of the documents
    expect(postCheck(input({ text: REFUSAL_SENTENCE.hu, toolsAttached: true })).text).toBe(REFUSAL_SENTENCE.hu);
    // An answer without the marker is replaced with the sentence of the documents, as before
    expect(postCheck(input({ text: 'Az Analízis I. jegyed jó (4).', toolReturnedRows: true, toolsAttached: true })).text).toBe(REFUSAL_SENTENCE.hu);
  });

  it('keeps the statement that the rows read from Neptun hold no such item as a personal answer', () => {
    // The prompt's rule on a tool result without the item asked for: no refusal sentence, what was
    // read and that it holds no such item, then the nearest items, each with the marker
    const text =
      'A Neptunból beolvasott 3, dátumot vagy határidőt tartalmazó üzenet (a legutóbbi legfeljebb 50 közül) egyike sem jelzi a tavaszi tárgyfelvétel kezdetét [Neptun]. ' +
      'A legközelebbi dátumot említő üzenet: Tutorálás: jelentkezés, a jelentkezési határidő 2026.10.30. [Neptun].';
    const result = postCheck(input({ text, blocks: [], toolReturnedRows: true, toolAnswered: true, toolsAttached: true, neptunLinked: true, closestSources: ['TVSZ'] }));
    expect(result).toMatchObject({ outcome: 'answer', neptun: true, review: false, cited: [] });
    expect(result.replaced).toBeUndefined();
    expect(result.text).toBe(text);
    // The same statement without a tool result behind it rests on nothing
    expect(postCheck(input({ text, blocks: [], toolsAttached: true, neptunLinked: true })).outcome).toBe('not_found');
  });
});
