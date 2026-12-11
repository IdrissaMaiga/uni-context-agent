import { describe, expect, it } from 'vitest';
import { reciprocalRankFusion } from './fusion.ts';
import { rerankTop, truncateToTokens, type Reranker, type SpanTokeniser } from './rerank.ts';

const ids = (...names: string[]) => names.map(chunkId => ({ chunkId }));
const list = (prefix: string, length: number) => Array.from({ length }, (_, i) => ({ chunkId: `${prefix}${i + 1}` }));

describe('reciprocal rank fusion', () => {
  it('sums 1 / (k + rank) over the lists, ranks counted from 1', () => {
    const fused = reciprocalRankFusion([ids('a', 'b', 'c'), ids('c', 'a')], 10);
    expect(fused.map(hit => hit.chunkId)).toEqual(['a', 'c', 'b']);
    expect(fused[0]!.score).toBeCloseTo(1 / 11 + 1 / 12, 12);
    expect(fused[1]!.score).toBeCloseTo(1 / 13 + 1 / 11, 12);
    expect(fused[2]!.score).toBeCloseTo(1 / 12, 12);
    expect(fused.map(hit => hit.ranks)).toEqual([[1, 2], [3, 1], [2, null]]);
  });

  it('keeps the rank-1 exact match above a chunk both lists merely tolerated at rank 30 when k = 10, not when k = 60', () => {
    // Section 6.3: a chunk at rank 1 in one list against a chunk at rank 30 in both lists of thirty
    const lexical = [{ chunkId: 'exact' }, ...list('l', 28), { chunkId: 'both' }];
    const dense = [...list('d', 29), { chunkId: 'both' }];
    const at10 = reciprocalRankFusion([lexical, dense], 10);
    const at60 = reciprocalRankFusion([lexical, dense], 60);
    const rank = (fused: typeof at10, id: string) => fused.findIndex(hit => hit.chunkId === id);
    expect(rank(at10, 'exact')).toBeLessThan(rank(at10, 'both'));
    expect(rank(at60, 'exact')).toBeGreaterThan(rank(at60, 'both'));
    expect(at10.find(hit => hit.chunkId === 'exact')!.score).toBeCloseTo(1 / 11, 12);
    expect(at10.find(hit => hit.chunkId === 'both')!.score).toBeCloseTo(2 / 40, 12);
  });

  it('breaks ties by the best single rank, then by chunk id, and counts a repeated id once per list', () => {
    expect(reciprocalRankFusion([ids('b', 'x'), ids('a', 'y')]).map(hit => hit.chunkId)).toEqual(['a', 'b', 'x', 'y']);
    const repeated = reciprocalRankFusion([ids('a', 'a', 'b')]);
    expect(repeated.map(hit => [hit.chunkId, hit.ranks[0]])).toEqual([['a', 1], ['b', 3]]);
    expect(() => reciprocalRankFusion([], -1)).toThrow();
    expect(reciprocalRankFusion([[], []])).toEqual([]);
  });
});

// One token per word, with spans
const wordTokeniser: SpanTokeniser = {
  tokenise: text => ({ spans: [...text.matchAll(/\S+/gu)].map(m => ({ start: m.index, end: m.index + m[0].length })) })
};

describe('reranking hook', () => {
  it('reorders the top candidates by relevance and leaves the rest in fused order', async () => {
    const seen: string[][] = [];
    const reranker: Reranker = {
      async rerank(_query, documents) {
        seen.push([...documents]);
        return { scores: documents.map(text => (text.includes('fee') ? 0.9 : 0.1)), servedBy: 'Fireworks' };
      }
    };
    const ranked = ['exam rules', 'late thesis fee', 'calendar', 'tail'];
    const { hits, servedBy } = await rerankTop(reranker, 'thesis fee', ranked, text => text, { depth: 3 });
    expect(hits.map(hit => [hit.item, hit.rerankScore])).toEqual([['late thesis fee', 0.9], ['exam rules', 0.1], ['calendar', 0.1], ['tail', null]]);
    expect(seen).toEqual([['exam rules', 'late thesis fee', 'calendar']]);
    expect(servedBy).toBe('Fireworks');
  });

  it('cuts each chunk to the token limit before it is sent', async () => {
    const seen: string[] = [];
    const reranker: Reranker = { rerank: async (_q, documents) => (seen.push(...documents), { scores: documents.map(() => 0) }) };
    await rerankTop(reranker, 'q', ['one two three four five'], text => text, { maxDocumentTokens: 3, tokeniser: wordTokeniser });
    expect(seen).toEqual(['one two three']);
    expect(truncateToTokens(wordTokeniser, 'short text', 3)).toBe('short text');
  });

  it('refuses a reranker answer of the wrong length', async () => {
    const reranker: Reranker = { rerank: async () => ({ scores: [1] }) };
    await expect(rerankTop(reranker, 'q', ['a', 'b'], text => text)).rejects.toThrow(/1 scores for 2/);
  });
});
