import { describe, expect, it } from 'vitest';
import type { Language } from '@rag/shared';
import { buildBm25Index, type IndexableChunk } from './bm25/index.ts';
import type { ContextChunk } from './context.ts';
import { fuseCrossLingual, otherLanguage, retrieveContextCrossLingual } from './cross-lingual.ts';
import type { DenseSearcher } from './dense.ts';
import { MVP_RETRIEVAL, type RankedCandidate, type RetrievalDependencies } from './retrieve.ts';

// The cross-lingual query of the chat: an English question whose answer is only in a Hungarian
// table row, which BM25 cannot match across languages and the dense branch ranks below English
// chunks of other documents.

const filters = { programmes: [], documentType: 'regulation' as const, validFrom: null, validTo: null, tags: [] };
const corpus: Array<IndexableChunk & { vector: number[] }> = [
  { chunkId: 'hu-day', language: 'hu', text: 'Egyetem Napja 2026. november 23.', filters: { ...filters, language: 'hu', documentVersionId: 'cal' }, vector: [0, 1, 0] },
  { chunkId: 'en-guide-1', language: 'en', text: 'The university thesis day of the semester is announced by the faculty.', filters: { ...filters, language: 'en', documentVersionId: 'guide' }, vector: [0.6, 0.4, 0] },
  { chunkId: 'en-guide-2', language: 'en', text: 'University semester rules for the day of the defence.', filters: { ...filters, language: 'en', documentVersionId: 'guide' }, vector: [0.7, 0.3, 0] }
];

const cosine = (a: readonly number[], b: readonly number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0) / (Math.hypot(...a) * Math.hypot(...b));

function deps(): RetrievalDependencies {
  const dense: DenseSearcher = {
    async search(vector, { n, filters: wanted }) {
      return corpus
        .filter(chunk => !wanted.language || chunk.language === wanted.language)
        .map(chunk => ({ chunkId: chunk.chunkId, similarity: cosine(vector, chunk.vector) }))
        .sort((x, y) => y.similarity - x.similarity)
        .slice(0, n);
    }
  };
  return {
    bm25: buildBm25Index(corpus, { chunkConfiguration: 'test', generation: 1 }),
    // The English question lands near the English guide, its Hungarian translation near the row
    embedQuery: async text => (/egyetem napja/iu.test(text) ? [0.05, 1, 0] : [1, 0.2, 0]),
    dense
  };
}

const provenance = (chunkId: string): ContextChunk => {
  const chunk = corpus.find(candidate => candidate.chunkId === chunkId)!;
  return {
    chunkId,
    documentId: chunk.filters.documentVersionId,
    documentVersionId: chunk.filters.documentVersionId,
    title: chunkId,
    url: null,
    language: chunk.language,
    headingPath: [],
    sectionNumber: null,
    page: null,
    validFrom: null,
    validTo: null,
    text: chunk.text,
    tokenCount: 100,
    bodyStart: corpus.indexOf(chunk) * 1000,
    bodyEnd: corpus.indexOf(chunk) * 1000 + chunk.text.length
  };
};

const options = (translate: (query: string, from: Language, to: Language) => Promise<string | null>, budget = 200) => ({
  loadChunks: async (ids: readonly string[]) => ids.map(provenance),
  budget,
  translate
});

describe('cross-lingual query of the chat', () => {
  it('translates into the other corpus language and brings the only-Hungarian row into a tight context', async () => {
    const asked: Array<[string, Language, Language]> = [];
    const translate = async (query: string, from: Language, to: Language) => (asked.push([query, from, to]), 'Mikor van az Egyetem Napja?');
    const request = { query: 'When is the University Day?', language: 'en' as const };

    const plain = await retrieveContextCrossLingual(request, MVP_RETRIEVAL, deps(), options(async () => null));
    expect(plain.context.blocks.map(b => b.chunkId)).not.toContain('hu-day');

    const result = await retrieveContextCrossLingual(request, MVP_RETRIEVAL, deps(), options(translate));
    expect(asked).toEqual([['When is the University Day?', 'en', 'hu']]);
    expect(result.ranked.findIndex(c => c.chunkId === 'hu-day')).toBeLessThan(plain.ranked.findIndex(c => c.chunkId === 'hu-day'));
    expect(result.context.blocks.map(b => b.chunkId)).toContain('hu-day');
    expect(result.crossLingual).toMatchObject({ query: 'Mikor van az Egyetem Napja?', language: 'hu', error: null });
    expect(result.crossLingual.bestSimilarity).toBeGreaterThan(0.99);
  });

  it('keeps the gate on the trace of the question itself', async () => {
    const request = { query: 'When is the University Day?', language: 'en' as const };
    const plain = await retrieveContextCrossLingual(request, MVP_RETRIEVAL, deps(), options(async () => null));
    const crossed = await retrieveContextCrossLingual(request, MVP_RETRIEVAL, deps(), options(async () => 'Mikor van az Egyetem Napja?'));
    expect(crossed.trace.bestSimilarity).toBe(plain.trace.bestSimilarity);
    expect(crossed.trace.bestSimilarity!).toBeLessThan(crossed.crossLingual.bestSimilarity!);
  });

  it('falls back to the question alone when the translation fails, is empty or repeats the question', async () => {
    const request = { query: 'When is the University Day?', language: 'en' as const };
    const plain = await retrieveContextCrossLingual(request, MVP_RETRIEVAL, deps(), options(async () => null));
    for (const translate of [async () => Promise.reject(new Error('rate limited')), async () => '  ', async () => 'when is the university day?']) {
      const result = await retrieveContextCrossLingual(request, MVP_RETRIEVAL, deps(), options(translate));
      expect(result.ranked.map(c => c.chunkId)).toEqual(plain.ranked.map(c => c.chunkId));
      expect(result.crossLingual.query).toBeNull();
    }
    const failed = await retrieveContextCrossLingual(request, MVP_RETRIEVAL, deps(), options(async () => Promise.reject(new Error('rate limited'))));
    expect(failed.crossLingual.error).toBe('rate limited');
  });

  it('fuses the two lists by reciprocal rank fusion with the k of the configuration', () => {
    const candidate = (chunkId: string): RankedCandidate => ({ chunkId, fusedScore: 0, bm25Rank: null, denseRank: null, similarity: null, rerankScore: null });
    const fused = fuseCrossLingual([candidate('a'), candidate('b')], [candidate('b'), candidate('c')], 10);
    expect(fused.map(c => c.chunkId)).toEqual(['b', 'a', 'c']);
    expect(fused[0]!.fusedScore).toBeCloseTo(1 / 12 + 1 / 11, 12);
    expect(otherLanguage('hu')).toBe('en');
    expect(otherLanguage('en')).toBe('hu');
  });
});
