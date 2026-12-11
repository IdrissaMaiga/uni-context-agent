import { describe, expect, it } from 'vitest';
import { assertCalibrated, evidenceGate, UncalibratedThresholdError } from './gate.ts';
import type { RetrievalTrace } from './retrieve.ts';

const trace = (overrides: Partial<RetrievalTrace> = {}) => ({ reranked: false, bestRerankScore: null, bestSimilarity: 0.9, ...overrides });

describe('evidence gate', () => {
  const thresholds = { cosine: 0.82, rerank: 0.4 };

  it('reads the best cosine similarity without reranking and passes only above the threshold', () => {
    expect(evidenceGate(trace({ bestSimilarity: 0.85 }), thresholds)).toEqual({ passed: true, scale: 'cosine', score: 0.85, threshold: 0.82 });
    expect(evidenceGate(trace({ bestSimilarity: 0.82 }), thresholds).passed).toBe(false);
    expect(evidenceGate(trace({ bestSimilarity: 0.5 }), thresholds).passed).toBe(false);
    expect(evidenceGate(trace({ bestSimilarity: null }), thresholds)).toEqual({ passed: false, scale: 'cosine', score: null, threshold: 0.82 });
  });

  it('reads the reranker score with reranking on, whatever the cosine says', () => {
    expect(evidenceGate(trace({ reranked: true, bestRerankScore: 0.3, bestSimilarity: 0.99 }), thresholds)).toEqual({ passed: false, scale: 'rerank', score: 0.3, threshold: 0.4 });
    expect(evidenceGate(trace({ reranked: true, bestRerankScore: 0.7, bestSimilarity: 0.1 }), thresholds).passed).toBe(true);
  });

  it('falls back to the cosine gate when the reranker left no score', () => {
    expect(evidenceGate(trace({ reranked: true, bestRerankScore: null, bestSimilarity: 0.9 }), thresholds).scale).toBe('cosine');
  });

  it('refuses to decide on an uncalibrated threshold, and the start-up check refuses to serve', () => {
    expect(() => evidenceGate(trace(), { cosine: null, rerank: null })).toThrow(UncalibratedThresholdError);
    expect(() => evidenceGate(trace({ reranked: true, bestRerankScore: 0.5 }), { cosine: 0.8, rerank: null })).toThrow(/reranker/);
    expect(() => assertCalibrated({ cosine: null, rerank: 0.4 }, false)).toThrow(/embedding/);
    expect(() => assertCalibrated({ cosine: 0.8, rerank: null }, true)).toThrow(/reranker/);
    expect(() => assertCalibrated({ cosine: 0.8, rerank: null }, false)).not.toThrow();
  });
});
