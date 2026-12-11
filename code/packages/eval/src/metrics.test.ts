import { describe, expect, it } from 'vitest';
import { coveredIntervals, ndcgAtK, questionMetrics, questionRecall, recallAtK, reciprocalRank, type RetrievedChunk } from './metrics.ts';
import type { Span } from './questions.ts';

const D = 'doc-hu';
const E = 'doc-en';
const chunk = (chunkId: string, bodyStart: number, bodyEnd: number, document = D): RetrievedChunk => ({ chunkId, document, bodyStart, bodyEnd });
const span = (start: number, end: number, document = D): Span => ({ document, start, end });

describe('hit rule', () => {
  it('counts a sentence covered by the union of retrieved chunk bodies, also when a cut splits it', () => {
    const sentence = [[span(100, 200)]];
    expect(questionRecall(sentence, [chunk('a', 0, 150)])).toBe(0);
    expect(questionRecall(sentence, [chunk('a', 0, 150), chunk('b', 140, 300)])).toBe(1);
    // Chunks of another document version do not cover it
    expect(questionRecall(sentence, [chunk('a', 0, 150), chunk('b', 140, 300, E)])).toBe(0);
  });

  it('joins two bodies separated by a blank only when told the gap is blank', () => {
    const sentence = [[span(100, 200)]];
    const cut = [chunk('a', 0, 150), chunk('b', 151, 300)];
    expect(questionRecall(sentence, cut)).toBe(0);
    expect(questionRecall(sentence, cut, (_doc, from, to) => to - from === 1)).toBe(1);
    expect(coveredIntervals(cut, () => true).get(D)).toEqual([[0, 300]]);
  });

  it('gives 1 when one alternative group is complete, otherwise the best share of a group', () => {
    const groups = [
      [span(0, 10), span(20, 30)],
      [span(0, 10, E)]
    ];
    expect(questionRecall(groups, [chunk('a', 0, 15)])).toBe(0.5);
    expect(questionRecall(groups, [chunk('a', 0, 15), chunk('b', 18, 40)])).toBe(1);
    expect(questionRecall(groups, [chunk('c', 0, 10, E)])).toBe(1);
    expect(questionRecall([], [chunk('a', 0, 15)])).toBe(0);
  });
});

describe('rank metrics', () => {
  const answer = [[span(100, 200)]];
  const ranked = [chunk('x', 500, 600), chunk('half', 0, 150), chunk('rest', 150, 260), chunk('y', 700, 800)];

  it('reads Recall@k over the first k chunks', () => {
    expect(recallAtK(answer, ranked, 1)).toBe(0);
    expect(recallAtK(answer, ranked, 2)).toBe(0);
    expect(recallAtK(answer, ranked, 3)).toBe(1);
  });

  it('takes the reciprocal of the first rank holding a complete answer', () => {
    expect(reciprocalRank(answer, ranked)).toBeCloseTo(1 / 3, 12);
    expect(reciprocalRank(answer, [chunk('x', 0, 50)])).toBe(0);
    expect(reciprocalRank(answer, [chunk('all', 50, 250)])).toBe(1);
  });

  it('cuts MRR at rank 10, so a complete answer below it counts as none', () => {
    const late = [...Array.from({ length: 10 }, (_, i) => chunk(`x${i}`, 500 + i * 10, 505 + i * 10)), chunk('all', 50, 250)];
    expect(reciprocalRank(answer, late)).toBeCloseTo(1 / 11, 12);
    expect(reciprocalRank(answer, late, undefined, 10)).toBe(0);
    expect(questionMetrics(answer, late, [])['mrr@10']).toBe(0);
  });

  it('scores nDCG with the recall each rank adds against the whole answer at rank 1', () => {
    expect(ndcgAtK(answer, [chunk('all', 50, 250)], 10)).toBe(1);
    expect(ndcgAtK(answer, ranked, 10)).toBeCloseTo(1 / Math.log2(4), 12);
    const twoUnits = [[span(0, 10), span(20, 30)]];
    expect(ndcgAtK(twoUnits, [chunk('a', 0, 10), chunk('b', 20, 30)], 10)).toBeCloseTo(0.5 + 0.5 / Math.log2(3), 12);
    expect(ndcgAtK(answer, [], 10)).toBe(0);
  });

  it('computes every metric of a question, Recall@budget on the assembled context', () => {
    const metrics = questionMetrics(answer, ranked, [chunk('half', 0, 150)]);
    expect(metrics).toEqual({
      'recall@1': 0,
      'recall@3': 1,
      'recall@5': 1,
      'recall@10': 1,
      'mrr@10': 1 / 3,
      'ndcg@10': 1 / Math.log2(4),
      'recall@budget': 0
    });
  });
});
