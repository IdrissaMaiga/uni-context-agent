import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChunkFilterRecord } from '@rag/shared';
import { describe, expect, it } from 'vitest';
import { indexFileName, listGenerations, nextGeneration, readIndexFile, writeIndexFile } from './file.ts';
import { buildBm25Index, EXACT_TERM_BOOST, idf, searchBm25, type IndexableChunk } from './index.ts';
import { stem } from './stem.ts';
import { terms, tokenise } from './tokenise.ts';

const filters = (overrides: Partial<ChunkFilterRecord> = {}): ChunkFilterRecord => ({
  programmes: [],
  documentType: 'regulation',
  validFrom: null,
  validTo: null,
  language: 'hu',
  tags: [],
  documentVersionId: 'v1',
  ...overrides
});

describe('tokenise', () => {
  it('lower-cases, keeps accents, drops stop words and stems by language', () => {
    expect(terms('A hallgatók a vizsgákra a Neptun rendszerben jelentkeznek.', 'hu')).toEqual(['hallgató', 'vizsga', 'neptu', 'rendszer', 'jelentkez']);
    expect(terms('The students register for the examinations in Neptun.', 'en')).toEqual(['student', 'regist', 'examin', 'neptun']);
  });

  it('preserves identifiers exactly: section numbers, subject codes, decimal headings and dates', () => {
    expect(tokenise('A 48. § és a § 12 szerint, 2.1 pont, 2026-09-01, NSXSFAHBNF tárgy.', 'hu')).toEqual([
      { term: '48.§', identifier: true },
      { term: '12.§', identifier: true },
      { term: '2.1', identifier: true },
      { term: 'pon', identifier: false },
      { term: '2026-09-01', identifier: true },
      { term: 'nsxsfahbnf', identifier: true },
      { term: 'tárgy', identifier: false }
    ]);
    expect(terms('48.§', 'hu')).toEqual(['48.§']);
    expect(terms('NSXSFAHBNF', 'en')).toEqual(['nsxsfahbnf']);
  });
});

describe('stem', () => {
  it('stems Hungarian and English forms with the Snowball algorithms', () => {
    expect(['hallgatók', 'hallgatónak', 'vizsgáknak', 'félévben', 'szabályzatban', 'beiratkozásra'].map(w => stem(w, 'hu'))).toEqual([
      'hallgató', 'hallgató', 'vizsga', 'félév', 'szabályzat', 'beiratkozás'
    ]);
    expect(['students', 'registered', 'registering', 'requirements', 'universities', 'running'].map(w => stem(w, 'en'))).toEqual([
      'student', 'regist', 'regist', 'requir', 'universiti', 'run'
    ]);
  });
});

describe('BM25 index', () => {
  // Three short English chunks with the term counts of a hand-computed example
  const corpus: IndexableChunk[] = [
    { chunkId: 'c1', language: 'en', text: 'exam exam exam registration', filters: filters({ language: 'en' }) },
    { chunkId: 'c2', language: 'en', text: 'exam registration deadline', filters: filters({ language: 'en' }) },
    { chunkId: 'c3', language: 'en', text: 'deadline deadline fee', filters: filters({ language: 'en' }) }
  ];
  const index = buildBm25Index(corpus, { chunkConfiguration: 'structure-512-64', generation: 1 });

  it('records lengths, the average length and flat postings', () => {
    expect(index.chunks.map(c => c.length)).toEqual([4, 3, 3]);
    expect(index.averageLength).toBeCloseTo(10 / 3, 10);
    expect(index.postings['exam']).toEqual([0, 3, 1, 1]);
    expect(index.postings['deadlin']).toEqual([1, 1, 2, 2]);
    expect(index.k1).toBe(1.2);
    expect(index.b).toBe(0.75);
  });

  it('scores with Okapi BM25 (k1 = 1.2, b = 0.75) as computed by hand', () => {
    // idf(exam) = ln(1 + (3 - 2 + 0.5) / (2 + 0.5)) = ln(1.6)
    expect(idf(3, 2)).toBeCloseTo(Math.log(1.6), 12);
    const hits = searchBm25(index, 'exam', { language: 'en' });
    expect(hits.map(h => h.chunkId)).toEqual(['c1', 'c2']);
    // c1: tf 3, length 4: ln(1.6) * 3 * 2.2 / (3 + 1.2 * (0.25 + 0.75 * 4 / (10 / 3))) = 0.47000 * 1.50685
    expect(hits[0]!.score).toBeCloseTo(0.70822, 4);
    // c2: tf 1, length 3: ln(1.6) * 2.2 / (1 + 1.2 * (0.25 + 0.75 * 3 / (10 / 3))) = 0.47000 * 1.04265
    expect(hits[1]!.score).toBeCloseTo(0.49005, 4);

    // Two query terms add up: c2 holds both and overtakes c1; c3 has deadline twice in 3 tokens
    const two = searchBm25(index, 'exam deadline', { language: 'en' });
    expect(two.map(h => h.chunkId)).toEqual(['c2', 'c1', 'c3']);
    const deadlineIdf = Math.log(1 + (3 - 2 + 0.5) / 2.5);
    expect(two[0]!.score).toBeCloseTo(0.49005 + deadlineIdf * 1.04265, 4);
    expect(two[1]!.score).toBeCloseTo(0.70822, 4);
    // c3: tf 2, length 3: ln(1.6) * 2 * 2.2 / (2 + 1.2 * (0.25 + 0.75 * 3 / (10 / 3))) = 0.47000 * 1.41479
    expect(two[2]!.score).toBeCloseTo(0.66496, 4);
    expect(searchBm25(index, 'the of', { language: 'en' })).toEqual([]);
    expect(searchBm25(index, 'missing', { language: 'en' })).toEqual([]);
  });

  it('matches identifiers exactly and both languages in one index', () => {
    const chunks: IndexableChunk[] = [
      { chunkId: 'hu1', language: 'hu', text: 'A 48. § a vizsgák rendjéről szól.', filters: filters() },
      { chunkId: 'hu2', language: 'hu', text: 'A 47. § a beiratkozásról szól.', filters: filters() },
      { chunkId: 'en1', language: 'en', text: 'Section 48 regulates examinations; subject NSXSFAHBNF.', filters: filters({ language: 'en' }) },
      { chunkId: 'en2', language: 'en', text: 'Subject NSXSFAHBNE is a different course.', filters: filters({ language: 'en' }) }
    ];
    const mixed = buildBm25Index(chunks, { chunkConfiguration: 'structure-512-64', generation: 1 });
    expect(searchBm25(mixed, '48. §', { language: 'hu' }).map(h => h.chunkId)).toEqual(['hu1']);
    expect(searchBm25(mixed, 'NSXSFAHBNF', { language: 'hu' }).map(h => h.chunkId)).toEqual(['en1']);
    expect(searchBm25(mixed, 'nsxsfahbnf', { language: 'en', exactTerms: ['NSXSFAHBNF'] }).map(h => h.chunkId)).toEqual(['en1']);
    // The Hungarian question stems with the Hungarian stemmer and reaches the Hungarian chunk
    expect(searchBm25(mixed, 'vizsgáknak', { language: 'hu' }).map(h => h.chunkId)).toEqual(['hu1']);
    // The English question stems with the English stemmer and reaches the English chunk
    expect(searchBm25(mixed, 'examination', { language: 'en' }).map(h => h.chunkId)).toEqual(['en1']);
  });

  it('weighs an identifier extracted from the question EXACT_TERM_BOOST times, even when the query holds it', () => {
    const chunks: IndexableChunk[] = [
      { chunkId: 'code', language: 'hu', text: 'NSXMI1HBNF kredit', filters: filters() },
      { chunkId: 'words', language: 'hu', text: 'mesterséges intelligencia kredit félév', filters: filters() },
      { chunkId: 'other', language: 'hu', text: 'egyéb szöveg', filters: filters() }
    ];
    const index = buildBm25Index(chunks, { chunkConfiguration: 'test', generation: 1 });
    const plain = searchBm25(index, 'NSXMI1HBNF mesterséges intelligencia', { language: 'hu' });
    const boosted = searchBm25(index, 'NSXMI1HBNF mesterséges intelligencia', { language: 'hu', exactTerms: ['NSXMI1HBNF'] });
    const codeScore = (hits: typeof plain) => hits.find(h => h.chunkId === 'code')!.score;
    expect(codeScore(boosted)).toBeCloseTo(EXACT_TERM_BOOST * codeScore(plain), 10);
    expect(boosted.find(h => h.chunkId === 'words')!.score).toBeCloseTo(plain.find(h => h.chunkId === 'words')!.score, 10);
  });

  it('applies the filters while scoring so that the top N holds only chunks that satisfy them', () => {
    const chunks: IndexableChunk[] = [
      { chunkId: 'old', language: 'hu', text: 'vizsga vizsga vizsga', filters: filters({ validFrom: '2024-09-01', validTo: '2025-08-31', programmes: ['BPROF-CSE'] }) },
      { chunkId: 'new', language: 'hu', text: 'vizsga vizsga', filters: filters({ validFrom: '2025-09-01', validTo: null, programmes: ['BPROF-CSE'], tags: ['exams'] }) },
      { chunkId: 'other', language: 'hu', text: 'vizsga', filters: filters({ programmes: ['MSC-CS'], documentType: 'curriculum' }) }
    ];
    const index = buildBm25Index(chunks, { chunkConfiguration: 'fixed-256-64', generation: 3 });
    expect(searchBm25(index, 'vizsga', { language: 'hu' }).map(h => h.chunkId)).toEqual(['old', 'new', 'other']);
    expect(searchBm25(index, 'vizsga', { language: 'hu', n: 1 }).map(h => h.chunkId)).toEqual(['old']);
    // With n = 1 the best chunk fails the date filter and the next one is returned, not an empty list
    expect(searchBm25(index, 'vizsga', { language: 'hu', n: 1, filters: { date: '2026-10-12' } }).map(h => h.chunkId)).toEqual(['new']);
    expect(searchBm25(index, 'vizsga', { language: 'hu', filters: { programme: 'MSC-CS' } }).map(h => h.chunkId)).toEqual(['other']);
    expect(searchBm25(index, 'vizsga', { language: 'hu', filters: { documentTypes: ['regulation'], tags: ['exams'] } }).map(h => h.chunkId)).toEqual(['new']);
    expect(searchBm25(index, 'vizsga', { language: 'hu', filters: { documentVersionIds: ['none'] } })).toEqual([]);
  });

  it('round-trips through a generation file that is never written over', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bm25-'));
    expect(indexFileName('structure-512-64', 1)).toBe('bm25-structure-512-64-1.idx');
    expect(() => indexFileName('../x', 1)).toThrow();
    expect(listGenerations(directory, 'structure-512-64')).toEqual([]);
    expect(nextGeneration(directory, 'structure-512-64')).toBe(1);

    const path = writeIndexFile(directory, index);
    expect(path).toBe(join(directory, 'bm25-structure-512-64-1.idx'));
    expect(() => writeIndexFile(directory, index)).toThrow(/EEXIST/);
    const loaded = readIndexFile(directory, 'structure-512-64', 1);
    expect(loaded).toEqual(index);
    expect(searchBm25(loaded, 'exam deadline', { language: 'en' })).toEqual(searchBm25(index, 'exam deadline', { language: 'en' }));

    writeIndexFile(directory, { ...index, generation: 2 });
    expect(listGenerations(directory, 'structure-512-64')).toEqual([1, 2]);
    expect(nextGeneration(directory, 'structure-512-64')).toBe(3);
    expect(listGenerations(directory, 'fixed-256-64')).toEqual([]);
    expect(() => readIndexFile(directory, 'structure-512-64', 9)).toThrow(/does not exist/);
  });
});
