import { describe, expect, it } from 'vitest';
import { ChunkConfigurationSchema, ChunkFilterRecordSchema, ChunkSchema, matchesFilters } from './chunking.ts';

describe('chunk configuration', () => {
  it('accepts the five strategies of the evaluation and rejects an overlap at or above the size', () => {
    expect(ChunkConfigurationSchema.parse({ name: 'structure-512-64', strategy: 'structure', size: 512, overlap: 64, tokeniser: 'xlm-r' })).toBeTruthy();
    expect(ChunkConfigurationSchema.parse({ name: 'fixed-384-0', strategy: 'fixed', size: 384, overlap: 0, tokeniser: 'xlm-r' })).toBeTruthy();
    expect(() => ChunkConfigurationSchema.parse({ name: 'x', strategy: 'fixed', size: 64, overlap: 64, tokeniser: 'xlm-r' })).toThrow();
    expect(() => ChunkConfigurationSchema.parse({ name: 'x', strategy: 'parent', size: 512, overlap: 0, tokeniser: 'xlm-r' })).toThrow();
  });

  it('validates a chunk record', () => {
    const chunk = { index: 0, text: 'A', tokenCount: 7, headingPath: ['45. §'], sectionNumber: '45. §', page: null, bodyStart: 0, bodyEnd: 1 };
    expect(ChunkSchema.parse(chunk)).toEqual(chunk);
    expect(() => ChunkSchema.parse({ ...chunk, text: '' })).toThrow();
  });
});

describe('retrieval filters', () => {
  const record = ChunkFilterRecordSchema.parse({
    programmes: ['BPROF-CSE'],
    documentType: 'regulation',
    validFrom: '2026-09-01',
    validTo: null,
    language: 'hu',
    tags: ['exams'],
    documentVersionId: 'v1'
  });

  it('passes everything without filters', () => {
    expect(matchesFilters(record, {})).toBe(true);
  });

  it('matches the programme, with an empty programme list applying to every programme', () => {
    expect(matchesFilters(record, { programme: 'BPROF-CSE' })).toBe(true);
    expect(matchesFilters(record, { programme: 'MSC-CS' })).toBe(false);
    expect(matchesFilters({ ...record, programmes: [] }, { programme: 'MSC-CS' })).toBe(true);
  });

  it('checks that the validity window covers the date', () => {
    expect(matchesFilters(record, { date: '2026-10-12' })).toBe(true);
    expect(matchesFilters(record, { date: '2026-08-31' })).toBe(false);
    expect(matchesFilters({ ...record, validTo: '2027-08-31' }, { date: '2027-09-01' })).toBe(false);
    expect(matchesFilters({ ...record, validFrom: null }, { date: '1999-01-01' })).toBe(true);
  });

  it('applies document type, language, tags and document version filters', () => {
    expect(matchesFilters(record, { documentTypes: ['regulation', 'procedure'] })).toBe(true);
    expect(matchesFilters(record, { documentTypes: ['curriculum'] })).toBe(false);
    expect(matchesFilters(record, { language: 'hu' })).toBe(true);
    expect(matchesFilters(record, { language: 'en' })).toBe(false);
    expect(matchesFilters(record, { tags: ['exams'] })).toBe(true);
    expect(matchesFilters(record, { tags: ['exams', 'fees'] })).toBe(false);
    expect(matchesFilters(record, { documentVersionIds: ['v1', 'v9'] })).toBe(true);
    expect(matchesFilters(record, { documentVersionIds: ['v2'] })).toBe(false);
  });
});
