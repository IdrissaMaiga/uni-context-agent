import type { RetrievalTrace } from './retrieve.ts';

// The evidence gate (architecture.md, Section 6.4): before generation, it decides whether the
// corpus holds enough evidence for the question. With reranking it reads the best relevance score
// of the reranker, otherwise the best cosine similarity of the dense branch, and passes when the
// score exceeds the threshold of the configuration whose scale it follows. The fused RRF score and
// the raw BM25 score are never read: neither has an absolute meaning.

export interface EvidenceThresholds {
  // Of the active embedding configuration; null until calibrated
  cosine: number | null;
  // Of the active reranker configuration; null until calibrated or without a reranker
  rerank: number | null;
}

export interface GateDecision {
  passed: boolean;
  scale: 'rerank' | 'cosine';
  // Null when the dense branch returned no candidate at all
  score: number | null;
  threshold: number;
  // The score was below the threshold and the gate passed by the continuity rule of the chat
  // (generation package, pipeline.ts): a follow-up whose context holds a passage that the answer
  // before it cited. Never set by evidenceGate itself, so no evaluation run carries it.
  continuity?: true;
}

// An uncalibrated model swap fails loudly instead of silently disabling the refusal behaviour
export class UncalibratedThresholdError extends Error {
  constructor(scale: 'rerank' | 'cosine') {
    super(`the active ${scale === 'rerank' ? 'reranker' : 'embedding'} configuration has no calibrated evidence threshold`);
    this.name = 'UncalibratedThresholdError';
  }
}

// The start-up check of Section 4.3: the application refuses to serve without calibrated thresholds
export function assertCalibrated(thresholds: EvidenceThresholds, rerankingEnabled: boolean): void {
  if (thresholds.cosine === null) throw new UncalibratedThresholdError('cosine');
  if (rerankingEnabled && thresholds.rerank === null) throw new UncalibratedThresholdError('rerank');
}

export function evidenceGate(trace: Pick<RetrievalTrace, 'reranked' | 'bestRerankScore' | 'bestSimilarity'>, thresholds: EvidenceThresholds): GateDecision {
  // A reranker that fell back leaves no rerank score; the cosine gate then decides (Section 3.5)
  if (trace.reranked && trace.bestRerankScore !== null) {
    if (thresholds.rerank === null) throw new UncalibratedThresholdError('rerank');
    return { passed: trace.bestRerankScore > thresholds.rerank, scale: 'rerank', score: trace.bestRerankScore, threshold: thresholds.rerank };
  }
  if (thresholds.cosine === null) throw new UncalibratedThresholdError('cosine');
  const score = trace.bestSimilarity;
  return { passed: score !== null && score > thresholds.cosine, scale: 'cosine', score, threshold: thresholds.cosine };
}
