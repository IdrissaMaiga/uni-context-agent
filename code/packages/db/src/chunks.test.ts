import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '../generated/client.ts';
import { loadContextChunks, loadServedContextChunks, translationGroupKey } from './chunks.ts';

// The language-version link (open item 10): the two language versions of a document share a
// translation group whichever of them stores the link, and a document without a link has none.

const HU = '0199e000-0000-7000-8000-00000000000a';
const EN = '0199e000-0000-7000-8000-00000000000b';
const CALENDAR = '0199e000-0000-7000-8000-00000000000c';

interface FakeDocument {
  id: string;
  title: string;
  canonicalUrl: string;
  languageVersionId: string | null;
  languageVersionOf: { id: string } | null;
}

function row(id: string, document: FakeDocument, language: 'hu' | 'en') {
  return {
    id,
    documentVersionId: `v-${document.id}`,
    language,
    headingPath: ['45. §'],
    sectionNumber: '45',
    page: 12,
    validFrom: new Date('2026-09-01T00:00:00Z'),
    validTo: null,
    text: `text of ${id}`,
    tokenCount: 100,
    bodyStart: 0,
    bodyEnd: 50,
    documentVersion: { contentHash: `hash-${document.id}`, document }
  };
}

// Only the one query loadContextChunks makes; rows come back in database order, not in rank order
function fakeDb(rows: ReturnType<typeof row>[]): PrismaClient {
  return { chunk: { findMany: async () => [...rows].reverse() } } as unknown as PrismaClient;
}

describe('translation group key', () => {
  it('gives both documents of a pair the same key and a document without a link none', () => {
    expect(translationGroupKey(HU, EN)).toBe(HU < EN ? HU : EN);
    expect(translationGroupKey(EN, HU)).toBe(translationGroupKey(HU, EN));
    expect(translationGroupKey(CALENDAR, null)).toBeNull();
    expect(translationGroupKey(CALENDAR, undefined)).toBeNull();
    expect(translationGroupKey(CALENDAR, CALENDAR)).toBeNull();
  });
});

describe('chunk reader', () => {
  it('reads the link from either side of the pair and keeps the rank order', async () => {
    // The Hungarian requirements system stores the link; the English one is its target
    const hu: FakeDocument = { id: HU, title: 'Tanulmányi és vizsgaszabályzat', canonicalUrl: 'https://uni-obuda.hu/hkr-hu.pdf', languageVersionId: EN, languageVersionOf: null };
    const en: FakeDocument = { id: EN, title: 'Study and examination regulations', canonicalUrl: 'https://uni-obuda.hu/hkr-en.pdf', languageVersionId: null, languageVersionOf: { id: HU } };
    const calendar: FakeDocument = { id: CALENDAR, title: 'A tanév rendje', canonicalUrl: '', languageVersionId: null, languageVersionOf: null };
    const db = fakeDb([row('c-en', en, 'en'), row('c-hu', hu, 'hu'), row('c-cal', calendar, 'hu')]);

    const chunks = await loadContextChunks(db, ['c-en', 'missing', 'c-hu', 'c-cal']);

    expect(chunks.map(chunk => chunk.chunkId)).toEqual(['c-en', 'c-hu', 'c-cal']);
    const [enChunk, huChunk, calendarChunk] = chunks;
    expect(enChunk!.translationGroup).not.toBeNull();
    expect(enChunk!.translationGroup).toBe(huChunk!.translationGroup);
    expect(calendarChunk!.translationGroup).toBeNull();
    expect(calendarChunk!.url).toBeNull();
    expect(huChunk).toMatchObject({ documentId: HU, documentVersionId: `v-${HU}`, validFrom: '2026-09-01', validTo: null, contentHash: `hash-${HU}` });
  });

  it('reads the served current versions only for the chat and the public API, and any version for the evaluation', async () => {
    const asked: unknown[] = [];
    const db = { chunk: { findMany: async (args: { where: unknown }) => (asked.push(args.where), []) } } as unknown as PrismaClient;
    await loadContextChunks(db, ['c1']);
    await loadServedContextChunks(db, ['c1']);
    expect(asked[0]).toEqual({ id: { in: ['c1'] } });
    expect(asked[1]).toEqual({ id: { in: ['c1'] }, documentVersion: { currentOf: { is: { status: { in: ['active', 'missing'] } } } } });
  });
});
