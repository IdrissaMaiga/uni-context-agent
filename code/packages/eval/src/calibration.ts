import { evidenceGate, type EvidenceThresholds } from '@rag/retrieval';
import type { QuestionResult } from './harness.ts';
import type { RunManifest } from './manifest.ts';
import { wilsonInterval } from './stats.ts';

// The evidence threshold rule and the refusal check (docs/evaluation-method.md, section 6;
// architecture.md, Sections 6.4 and 10.3). Both read only the gate's scores of a retrieval run,
// which the harness records for every question with the gate off: the best cosine similarity of the
// dense branch, or with reranking the best relevance score of the reranker. Nothing here calls a
// model or the database.

export type GateScale = 'cosine' | 'rerank';

// The scale the gate of the run's configuration reads: the reranker's score when the run reranked
export function runGateScale(manifest: Pick<RunManifest, 'configuration'>): GateScale {
  return manifest.configuration.reranker ? 'rerank' : 'cosine';
}

// The configuration whose threshold the scale follows (gate.ts): the embedding configuration for
// the cosine scale, the reranker configuration for the rerank scale
export function thresholdTarget(manifest: Pick<RunManifest, 'configuration'>, scale: GateScale): { table: 'embedding' | 'reranker'; name: string } {
  if (scale === 'rerank') {
    if (!manifest.configuration.reranker) throw new Error('the rerank scale needs a run with a reranker');
    return { table: 'reranker', name: manifest.configuration.reranker.name };
  }
  return { table: 'embedding', name: manifest.configuration.embedding.name };
}

export function gateScore(result: Pick<QuestionResult, 'bestSimilarity' | 'bestRerankScore'>, scale: GateScale): number | null {
  return scale === 'rerank' ? result.bestRerankScore : result.bestSimilarity;
}

export interface Rate {
  count: number;
  n: number;
  rate: number;
  // Wilson score interval at 95 per cent (stats.ts)
  lower: number;
  upper: number;
}

// A proportion reported as a descriptive figure, without an interval: its n counts units that are
// not independent (the two questions of a pair)
export interface Proportion {
  count: number;
  n: number;
  rate: number;
}

export const proportionOf = (count: number, n: number): Proportion => ({ count, n, rate: n === 0 ? Number.NaN : count / n });

export function rateOf(count: number, n: number): Rate {
  const interval = wilsonInterval(count, n);
  return { count, n, rate: interval.rate, lower: interval.lower, upper: interval.upper };
}

// The rule of the evaluation method: the lowest value at which at most one in ten of the negatives
// passes (one of ten, two of twenty). The gate passes on a score above the threshold (gate.ts), so
// that value is the score just below the allowed number of highest negatives: on ten negatives the
// second-highest, on twenty the third-highest (fewer pass when scores are equal). A negative without
// a score never passes and does not count.
export const NEGATIVES_PER_ACCEPT = 10;

export function thresholdFromNegatives(scores: ReadonlyArray<number | null>): number {
  const scored = scores.filter((score): score is number => score !== null && Number.isFinite(score)).sort((x, y) => y - x);
  const allowed = Math.max(1, Math.floor(scored.length / NEGATIVES_PER_ACCEPT));
  if (scored.length < allowed + 1) throw new Error(`the rule needs at least two scored negatives, and ${scored.length} have a score`);
  return scored[allowed]!;
}

export const CALIBRATION_RULE = 'the lowest threshold at which at most one in ten negatives passes (the gate passes on a score above it): on ten negatives the second-highest score, on twenty the third-highest';
export const PAIR_REFUSAL_RULE = 'a pair counts as falsely refused when the gate refuses both of its questions';

export interface GateDecisionRecord {
  questionId: string;
  set: QuestionResult['set'];
  pairId: string | null;
  score: number | null;
  passed: boolean;
}

export interface GateRates {
  // Refusal questions the gate let through
  falseAccept: Rate;
  // Answerable pairs the gate refused (PAIR_REFUSAL_RULE): the primary false-refusal rate, with its
  // Wilson interval over the pairs, the independent information needs (Section 10.3)
  falseRefusePairs: Rate;
  // Answerable questions the gate refused: descriptive, without an interval, since the two
  // questions of a pair are not independent
  falseRefuseQuestions: Proportion;
  pairRule: string;
  decisions: GateDecisionRecord[];
}

// The gate decision of every question at the thresholds, read through the production gate
export function gateRates(results: readonly QuestionResult[], scale: GateScale, thresholds: EvidenceThresholds): GateRates {
  const scored = results.filter(r => r.set === 'refusal' || r.set === 'answerable');
  const decisions = scored.map(r => {
    const decision = evidenceGate({ reranked: scale === 'rerank', bestRerankScore: r.bestRerankScore, bestSimilarity: r.bestSimilarity }, thresholds);
    return { questionId: r.questionId, set: r.set, pairId: r.pairId, score: decision.score, passed: decision.passed };
  });
  const refusal = decisions.filter(d => d.set === 'refusal');
  const answerable = decisions.filter(d => d.set === 'answerable');
  const pairs = new Map<string, GateDecisionRecord[]>();
  for (const d of answerable) {
    if (d.pairId === null) throw new Error(`answerable question ${d.questionId} has no pair`);
    pairs.set(d.pairId, [...(pairs.get(d.pairId) ?? []), d]);
  }
  return {
    falseAccept: rateOf(refusal.filter(d => d.passed).length, refusal.length),
    falseRefusePairs: rateOf([...pairs.values()].filter(members => members.every(d => !d.passed)).length, pairs.size),
    falseRefuseQuestions: proportionOf(answerable.filter(d => !d.passed).length, answerable.length),
    pairRule: PAIR_REFUSAL_RULE,
    decisions
  };
}

const thresholdsFor = (scale: GateScale, threshold: number, cosine: number | null = null): EvidenceThresholds =>
  scale === 'rerank' ? { cosine, rerank: threshold } : { cosine: threshold, rerank: null };

export interface Calibration extends GateRates {
  scale: GateScale;
  threshold: number;
  rule: string;
  // The negatives' scores, highest first, as the rule read them
  negatives: Array<{ questionId: string; score: number | null }>;
}

// The calibration of the development run: the threshold of the rule on the run's scale, with the
// false-accept and false-refuse rates it gives on the same development questions (descriptive: the
// threshold was chosen on them)
export function calibrate(results: readonly QuestionResult[], scale: GateScale): Calibration {
  const negatives = results.filter(r => r.set === 'refusal').map(r => ({ questionId: r.questionId, score: gateScore(r, scale) }));
  if (negatives.length === 0) throw new Error('the run holds no refusal question, so there is no negative to calibrate on');
  const threshold = thresholdFromNegatives(negatives.map(n => n.score));
  // A reranked run whose reranker returned no score for a question falls back to the cosine gate in
  // production; the calibration of the rerank scale treats it as refused, as the harness never
  // scores a fallback
  const rates = gateRates(results, scale, thresholdsFor(scale, threshold, Number.POSITIVE_INFINITY));
  return { scale, threshold, rule: CALIBRATION_RULE, negatives: [...negatives].sort((x, y) => (y.score ?? Number.NEGATIVE_INFINITY) - (x.score ?? Number.NEGATIVE_INFINITY)), ...rates };
}

export interface RefusalCheck extends GateRates {
  scale: GateScale;
  thresholds: EvidenceThresholds;
}

// The refusal check (evaluation method, section 6): the frozen thresholds, the gate decision only
export function refusalCheck(results: readonly QuestionResult[], scale: GateScale, thresholds: EvidenceThresholds): RefusalCheck {
  return { scale, thresholds, ...gateRates(results, scale, thresholds) };
}

const percent = (r: Rate) => `${r.count} of ${r.n} (${(r.rate * 100).toFixed(1)} %, 95 % Wilson interval ${(r.lower * 100).toFixed(1)} to ${(r.upper * 100).toFixed(1)} %)`;
const plainPercent = (r: Proportion) => `${r.count} of ${r.n} (${(r.rate * 100).toFixed(1)} %)`;

export function gateRatesMarkdown(rates: GateRates): string[] {
  return [
    `- False accepts (refusal questions the gate let through): ${percent(rates.falseAccept)}.`,
    `- False refusals of answerable pairs, ${rates.pairRule}: ${percent(rates.falseRefusePairs)}. The pairs are the independent information needs, so this is the false-refusal rate with its interval.`,
    `- False refusals of answerable questions, descriptive: ${plainPercent(rates.falseRefuseQuestions)}. The two questions of a pair ask one need, so no interval is given over the questions.`
  ];
}

export function calibrationMarkdown(run: string, calibration: Calibration): string {
  return [
    `# Evidence threshold calibration of ${run}`,
    '',
    `Scale: ${calibration.scale === 'rerank' ? 'best reranker relevance score' : 'best cosine similarity of the dense branch'}. Rule: ${calibration.rule}.`,
    `Threshold: ${calibration.threshold}.`,
    '',
    ...gateRatesMarkdown(calibration),
    '',
    '| Negative | Score | Passes |',
    '|---|---|---|',
    ...calibration.negatives.map(n => `| ${n.questionId} | ${n.score ?? 'none'} | ${n.score !== null && n.score > calibration.threshold ? 'yes' : 'no'} |`),
    ''
  ].join('\n');
}

export function refusalCheckMarkdown(run: string, check: RefusalCheck): string {
  return [
    `# Refusal check of ${run}`,
    '',
    `Gate decision only, read from the scores the run recorded, at the frozen thresholds (cosine ${check.thresholds.cosine ?? 'none'}, rerank ${check.thresholds.rerank ?? 'none'}; scale ${check.scale}). Nothing is tuned on these questions.`,
    '',
    ...gateRatesMarkdown(check),
    '',
    '| Question | Set | Pair | Score | Gate |',
    '|---|---|---|---|---|',
    ...check.decisions.map(d => `| ${d.questionId} | ${d.set} | ${d.pairId ?? ''} | ${d.score ?? 'none'} | ${d.passed ? 'passed' : 'refused'} |`),
    ''
  ].join('\n');
}
