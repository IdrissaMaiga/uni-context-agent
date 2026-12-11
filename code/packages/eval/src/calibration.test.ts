import { describe, expect, it } from 'vitest';
import { calibrate, calibrationMarkdown, gateRates, rateOf, refusalCheck, refusalCheckMarkdown, runGateScale, thresholdFromNegatives, thresholdTarget } from './calibration.ts';
import type { QuestionResult } from './harness.ts';

function result(questionId: string, set: 'answerable' | 'refusal', score: number | null, pairId: string | null = null, rerank: number | null = null): QuestionResult {
  return {
    questionId,
    set,
    pairId,
    language: questionId.endsWith('-en') ? 'en' : 'hu',
    kind: 'deadlines',
    split: 'development',
    metrics: null,
    rankedChunkIds: [],
    contextChunkIds: [],
    latencyMs: 1,
    bestSimilarity: score,
    bestRerankScore: rerank,
    unlocatedUnits: 0,
    languages: null
  };
}

// Ten negatives and six pairs
const negatives = [0.81, 0.86, 0.79, 0.84, 0.8, 0.77, null, 0.83, 0.78, 0.82].map((score, i) => result(`R${i + 1}`, 'refusal', score));
const answerable = [
  ['SQ1', 0.9, 0.88],
  ['SQ2', 0.85, 0.83],
  ['SQ3', 0.8, 0.84],
  ['P06', 0.91, 0.92],
  ['P15', 0.87, 0.89],
  ['P22', 0.95, 0.9]
].flatMap(([pair, hu, en]) => [result(`${pair}-hu`, 'answerable', hu as number, pair as string), result(`${pair}-en`, 'answerable', en as number, pair as string)]);

describe('evidence threshold rule', () => {
  it('lets at most one in ten negatives pass: the second-highest score of up to nineteen, the third-highest of twenty', () => {
    expect(thresholdFromNegatives([0.81, 0.86, null, 0.84])).toBe(0.84);
    // Two equal highest scores: neither passes
    expect(thresholdFromNegatives([0.86, 0.86, 0.5])).toBe(0.86);
    const twenty = Array.from({ length: 20 }, (_, i) => (50 + i) / 100);
    expect(thresholdFromNegatives(twenty)).toBe(0.67);
    expect(thresholdFromNegatives(twenty.slice(1))).toBe(0.68);
    expect(() => thresholdFromNegatives([0.9, null])).toThrow(/at least two scored negatives, and 1 have a score/);
  });

  it('calibrates a development run on the scale its gate reads and reports the rates with Wilson intervals', () => {
    const calibration = calibrate([...negatives, ...answerable], 'cosine');
    expect(calibration.threshold).toBe(0.84);
    expect(calibration.negatives[0]).toEqual({ questionId: 'R2', score: 0.86 });
    expect(calibration.negatives.at(-1)).toEqual({ questionId: 'R7', score: null });
    expect(calibration.falseAccept).toMatchObject({ count: 1, n: 10, rate: 0.1 });
    expect(calibration.falseAccept.lower).toBeCloseTo(0.0179, 3);
    expect(calibration.falseAccept.upper).toBeCloseTo(0.4042, 3);
    // Refused (score not above 0.84): SQ2-en 0.83, SQ3-hu 0.80, SQ3-en 0.84 (equal, not above)
    // Per question descriptive only, without an interval
    expect(calibration.falseRefuseQuestions).toEqual({ count: 3, n: 12, rate: 0.25 });
    // Only SQ3 has both members refused; the pairs carry the interval
    expect(calibration.falseRefusePairs).toMatchObject({ count: 1, n: 6 });
    expect(calibration.falseRefusePairs.lower).toBeGreaterThan(0);
    expect(calibration.falseRefusePairs.upper).toBeLessThan(1);
    const markdown = calibrationMarkdown('dev-run', calibration);
    expect(markdown).toContain('Threshold: 0.84.');
    expect(markdown).toContain('a pair counts as falsely refused when the gate refuses both of its questions');
    expect(markdown).toContain('| R2 | 0.86 | yes |');
  });

  it('reads the reranker score of a reranked run and treats a missing one as refused', () => {
    const reranked = [result('R1', 'refusal', 0.9, null, 0.2), result('R2', 'refusal', 0.9, null, 0.6), result('R3', 'refusal', 0.9, null, 0.4), result('SQ1-hu', 'answerable', 0.9, 'SQ1', null), result('SQ1-en', 'answerable', 0.9, 'SQ1', 0.7)];
    const calibration = calibrate(reranked, 'rerank');
    expect(calibration.threshold).toBe(0.4);
    expect(calibration.falseRefuseQuestions.count).toBe(1);
    expect(calibration.falseRefusePairs.count).toBe(0);
  });

  it('names the scale and the configuration of a run', () => {
    const manifest = (reranker: { name: string } | null) => ({ configuration: { chunk: { name: 'c' }, embedding: { name: 'e5_large', model: '', endpoint: '', provider: '', servedBy: [] }, reranker: reranker && { ...reranker, model: '', endpoint: '', provider: '', servedBy: [] }, retrieval: { method: 'hybrid', candidates: 30, rrfK: 10, contextBudget: 3000, reranking: false } } });
    expect(runGateScale(manifest(null))).toBe('cosine');
    expect(runGateScale(manifest({ name: 'qwen3_reranker_8b' }))).toBe('rerank');
    expect(thresholdTarget(manifest(null), 'cosine')).toEqual({ table: 'embedding', name: 'e5_large' });
    expect(thresholdTarget(manifest({ name: 'qwen3_reranker_8b' }), 'rerank')).toEqual({ table: 'reranker', name: 'qwen3_reranker_8b' });
    expect(() => thresholdTarget(manifest(null), 'rerank')).toThrow(/needs a run with a reranker/);
  });
});

describe('refusal check', () => {
  it('reads only the gate decision at the frozen threshold, per question and per pair', () => {
    const check = refusalCheck([...negatives, ...answerable], 'cosine', { cosine: 0.82, rerank: null });
    expect(check.falseAccept).toMatchObject({ count: 3, n: 10 });
    // SQ3-hu (0.80) is refused, its English twin (0.84) is not, so no pair is refused
    expect(check.falseRefuseQuestions).toMatchObject({ count: 1, n: 12 });
    expect(check.falseRefusePairs).toMatchObject({ count: 0, n: 6 });
    expect(check.decisions.find(d => d.questionId === 'R7')).toMatchObject({ score: null, passed: false });
    expect(refusalCheck([...negatives, ...answerable], 'cosine', { cosine: 0.85, rerank: null }).falseRefusePairs).toMatchObject({ count: 2, n: 6 });
    const markdown = refusalCheckMarkdown('eval-run', check);
    expect(markdown).toContain('False refusals of answerable pairs, a pair counts as falsely refused when the gate refuses both of its questions: 0 of 6 (0.0 %, 95 % Wilson interval');
    expect(markdown).toContain('False refusals of answerable questions, descriptive: 1 of 12 (8.3 %). The two questions of a pair ask one need, so no interval');
  });

  it('refuses to decide without a calibrated threshold, as the gate does', () => {
    expect(() => gateRates(negatives, 'cosine', { cosine: null, rerank: null })).toThrow(/no calibrated evidence threshold/);
    expect(rateOf(0, 0).rate).toBeNaN();
  });
});
