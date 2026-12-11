import { describe, expect, it } from 'vitest';
import { assembleContext, isNearDuplicate, presentationOrder, renderContext, type ContextChunk } from './context.ts';

let counter = 0;
function chunk(overrides: Partial<ContextChunk> = {}): ContextChunk {
  counter += 1;
  return {
    chunkId: `c${counter}`,
    documentId: 'd1',
    documentVersionId: 'v1',
    title: 'Tanulmányi és Vizsgaszabályzat',
    url: 'https://uni-obuda.hu/tvsz.pdf',
    language: 'hu',
    headingPath: ['IV. fejezet', '48. §'],
    sectionNumber: '48. §',
    page: 83,
    validFrom: '2026-09-01',
    validTo: null,
    text: 'Szöveg.',
    tokenCount: 500,
    bodyStart: counter * 10_000,
    bodyEnd: counter * 10_000 + 2000,
    ...overrides
  };
}

describe('context assembly', () => {
  it('takes chunks in rank order until the 3000-token budget is reached, with no cap on their number', () => {
    const ranked = Array.from({ length: 14 }, () => chunk({ tokenCount: 256 }));
    const context = assembleContext(ranked, { language: 'hu' });
    // Eleven 256-token chunks fit in 3000 tokens (Section 6.5)
    expect(context.rankedChunkIds).toEqual(ranked.slice(0, 11).map(c => c.chunkId));
    expect(context.usedTokens).toBe(11 * 256);
    expect(context.dropped.map(d => [d.rank, d.reason])).toEqual([[12, 'budget'], [13, 'budget'], [14, 'budget']]);
    expect(assembleContext(ranked, { language: 'hu', budget: 600 }).rankedChunkIds).toHaveLength(2);
  });

  it('stops at the first chunk that does not fit, so later smaller chunks do not jump the rank order', () => {
    const ranked = [chunk({ tokenCount: 2900 }), chunk({ tokenCount: 200 }), chunk({ tokenCount: 50 })];
    expect(assembleContext(ranked, { language: 'hu' }).rankedChunkIds).toEqual([ranked[0]!.chunkId]);
  });

  it('removes a near-duplicate but keeps neighbours that share only the configured overlap', () => {
    const first = chunk({ bodyStart: 0, bodyEnd: 2000 });
    // The next chunk of a 512/64 split: shares about an eighth of its body
    const neighbour = chunk({ bodyStart: 1750, bodyEnd: 3750 });
    // A chunk of another build or a re-cut lying mostly inside the first
    const duplicate = chunk({ bodyStart: 400, bodyEnd: 2200 });
    const otherVersion = chunk({ documentVersionId: 'v2', bodyStart: 0, bodyEnd: 2000 });
    const context = assembleContext([first, neighbour, duplicate, otherVersion], { language: 'hu' });
    expect(context.rankedChunkIds).toEqual([first.chunkId, neighbour.chunkId, otherVersion.chunkId]);
    expect(context.dropped).toEqual([{ chunkId: duplicate.chunkId, rank: 3, reason: 'near_duplicate' }]);
    expect(context.usedTokens).toBe(1500);
    expect(isNearDuplicate(chunk({ bodyStart: 0, bodyEnd: 100 }), chunk({ bodyStart: 50, bodyEnd: 200 }))).toBe(false);
    expect(isNearDuplicate(chunk({ bodyStart: 0, bodyEnd: 100 }), chunk({ bodyStart: 49, bodyEnd: 200 }))).toBe(true);
  });

  it('with the preference of the chat, lets a language version displace the other only once it is in the context', () => {
    // The Hungarian freshmen page holds the camp; its English version ranks far below the budget
    const hu = chunk({ language: 'hu', documentId: 'd-hu', documentVersionId: 'v-hu', translationGroup: 'fresh', tokenCount: 1000 });
    const filler = [chunk({ tokenCount: 1000 }), chunk({ tokenCount: 1000 })];
    const enLate = chunk({ language: 'en', documentId: 'd-en', documentVersionId: 'v-en', translationGroup: 'fresh', tokenCount: 1000 });
    const ranked = [hu, ...filler, enLate];
    expect(assembleContext(ranked, { language: 'en' }).rankedChunkIds).not.toContain(hu.chunkId);
    const chat = assembleContext(ranked, { language: 'en', languagePreference: 'context' });
    expect(chat.rankedChunkIds).toEqual([hu.chunkId, filler[0]!.chunkId, filler[1]!.chunkId]);
    // A version of the question's language kept first still displaces the other one
    const enFirst = chunk({ language: 'en', documentId: 'd-en', documentVersionId: 'v-en2', translationGroup: 'tvsz2', tokenCount: 100 });
    const huLater = chunk({ language: 'hu', documentId: 'd-hu', documentVersionId: 'v-hu2', translationGroup: 'tvsz2', tokenCount: 100 });
    const both = assembleContext([enFirst, huLater], { language: 'en', languagePreference: 'context' });
    expect(both.dropped).toEqual([{ chunkId: huLater.chunkId, rank: 2, reason: 'other_language_version' }]);
  });

  it('keeps the version in the language of the question where both language versions qualify', () => {
    const en = chunk({ language: 'en', documentId: 'd-en', documentVersionId: 'v-en', translationGroup: 'tvsz' });
    const hu = chunk({ language: 'hu', documentId: 'd-hu', documentVersionId: 'v-hu', translationGroup: 'tvsz' });
    const enOnly = chunk({ language: 'en', documentId: 'd-x', documentVersionId: 'v-x', translationGroup: 'calendar' });
    const ungrouped = chunk({ language: 'en', documentVersionId: 'v-y' });
    const context = assembleContext([en, hu, enOnly, ungrouped], { language: 'hu' });
    expect(context.rankedChunkIds).toEqual([hu.chunkId, enOnly.chunkId, ungrouped.chunkId]);
    expect(context.dropped).toEqual([{ chunkId: en.chunkId, rank: 1, reason: 'other_language_version' }]);
    expect(assembleContext([en, hu], { language: 'en' }).rankedChunkIds).toEqual([en.chunkId]);
  });

  it('presents the highest-ranked chunk first and the second-highest last, numbered for citation', () => {
    expect(presentationOrder([1, 2, 3, 4, 5])).toEqual([1, 3, 5, 4, 2]);
    expect(presentationOrder([1, 2])).toEqual([1, 2]);
    const ranked = [chunk({ tokenCount: 10 }), chunk({ tokenCount: 10 }), chunk({ tokenCount: 10 })];
    const context = assembleContext(ranked, { language: 'hu' });
    expect(context.blocks.map(b => [b.chunkId, b.rank, b.citation])).toEqual([
      [ranked[0]!.chunkId, 1, 1],
      [ranked[2]!.chunkId, 3, 2],
      [ranked[1]!.chunkId, 2, 3]
    ]);
    // Recall@budget reads the rank order, not the presentation order
    expect(context.rankedChunkIds).toEqual(ranked.map(c => c.chunkId));
  });

  it('renders each block with its number and provenance', () => {
    const context = assembleContext([chunk({ text: 'Legfeljebb két alkalommal.', tokenCount: 10 })], { language: 'hu' });
    expect(renderContext(context)).toBe(
      [
        '[1] Tanulmányi és Vizsgaszabályzat',
        'Section path: IV. fejezet > 48. §',
        'Section: 48. §',
        'Valid: 2026-09-01 to open',
        'Source: https://uni-obuda.hu/tvsz.pdf (page 83)',
        '',
        'Legfeljebb két alkalommal.'
      ].join('\n')
    );
    expect(assembleContext([], { language: 'en' })).toEqual({ blocks: [], rankedChunkIds: [], usedTokens: 0, budget: 3000, dropped: [] });
  });
});
