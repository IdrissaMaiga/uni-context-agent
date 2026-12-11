import { describe, expect, it } from 'vitest';
import { seededRandom } from '../stats.ts';
import { distribution, embeddingCost, filterSets, nearbyVector, randomUnitVector, recallAgainst, sampleQueries, verdict, criterion } from './measures.ts';

describe('measures', () => {
  it('samples the same queries for the same seed, without repetition', () => {
    const chunks = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, text: `szó ${'a '.repeat(i % 20)}`.trim(), language: 'hu' as const }));
    const first = sampleQueries(chunks, 5, 7);
    expect(sampleQueries(chunks, 5, 7)).toEqual(first);
    expect(new Set(first.map(q => q.sourceChunk)).size).toBe(5);
    for (const query of first) expect(query.text.split(' ')).toHaveLength(12);
  });

  it('draws unit vectors, and query vectors near their base', () => {
    const random = seededRandom(1);
    const base = randomUnitVector(64, random);
    expect(Math.hypot(...base)).toBeCloseTo(1, 10);
    const near = nearbyVector(base, 0.5, random);
    const cosine = base.reduce((sum, x, i) => sum + x * near[i]!, 0);
    expect(cosine).toBeGreaterThan(0.8);
  });

  it('computes recall against the exact list', () => {
    expect(recallAgainst(['a', 'b', 'x'], ['a', 'b', 'c', 'd'])).toBe(0.5);
    expect(recallAgainst([], [])).toBe(1);
  });

  it('summarises a distribution and the embedding cost', () => {
    expect(distribution([1, 2, 3, 4, 100])).toMatchObject({ n: 5, p50: 3, max: 100 });
    expect(embeddingCost(1_000_000, 'e5_large').usd).toBeCloseTo(0.01, 10);
    expect(() => embeddingCost(1, 'unknown')).toThrow();
  });

  it('runs every query with the narrow filter sets', () => {
    expect(filterSets('P').map(set => set.name)).toContain('calendar+date');
  });

  it('accepts only when no criterion fails or is missing', () => {
    const pass = criterion('A', 'a', '1', '1', true);
    expect(verdict([pass])).toBe('accepted');
    expect(verdict([pass, criterion('B', 'b', '1', '1', null)])).toBe('open');
    expect(verdict([pass, criterion('C', 'c', '1', '1', false)])).toBe('rejected');
  });
});
