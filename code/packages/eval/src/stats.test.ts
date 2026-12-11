import { describe, expect, it } from 'vitest';
import {
  compareWithLeader,
  pairCounts,
  pairedClusterBootstrap,
  quantile,
  seededRandom,
  selectConfiguration,
  signTest,
  wilsonInterval,
  type ConfigurationScores,
  type PairedValue
} from './stats.ts';

// 24 cross-lingual pairs, two questions each; `better` pairs gain `gain` on both questions
function paired(better: number, worse: number, gain = 0.5): PairedValue[] {
  return Array.from({ length: 24 }, (_, p) => {
    const delta = p < better ? gain : p < better + worse ? -gain : 0;
    return ['hu', 'en'].map(language => ({ questionId: `q${p}-${language}`, cluster: `p${p}`, value: 0.5 + delta, leader: 0.5 }));
  }).flat();
}

describe('sign test', () => {
  it('gives the exact two-sided binomial p on the untied pairs', () => {
    expect(signTest(4, 0)).toBe(0.125);
    expect(signTest(0, 4)).toBe(0.125);
    expect(signTest(10, 0)).toBeCloseTo(2 / 1024, 15);
    expect(signTest(3, 3)).toBe(1);
    expect(signTest(0, 0)).toBe(1);
    expect(signTest(18, 6)).toBeCloseTo(0.022656, 5);
  });
});

describe('paired cluster bootstrap', () => {
  it('resamples whole pairs and is reproducible from its seed', () => {
    const values = paired(6, 2);
    const first = pairedClusterBootstrap(values, { seed: 42, resamples: 2000 });
    expect(pairedClusterBootstrap(values, { seed: 42, resamples: 2000 })).toEqual(first);
    expect(first.difference).toBeCloseTo((6 - 2) * 0.5 / 24, 12);
    expect(first.lower).toBeLessThan(first.difference);
    expect(first.upper).toBeGreaterThan(first.difference);
    expect(pairCounts(values)).toEqual({ better: 6, worse: 2, tied: 16 });
  });

  it('reproduces the case of Section 10.3: four pairs better, none worse, 20 tied is not distinguished', () => {
    const values = paired(4, 0);
    const interval = pairedClusterBootstrap(values, { seed: 1 });
    expect(interval.lower).toBeGreaterThan(0);
    expect(signTest(4, 0)).toBe(0.125);
    const comparisons = compareWithLeader(
      [
        { id: 'leader', values: values.map(v => ({ questionId: v.questionId, cluster: v.cluster, value: v.value })) },
        { id: 'other', values: values.map(v => ({ questionId: v.questionId, cluster: v.cluster, value: v.leader })) }
      ],
      { seed: 1 }
    );
    expect(comparisons.map(c => [c.id, c.leader, c.distinguished, c.better, c.worse, c.tied])).toEqual([
      ['leader', true, false, 0, 0, 0],
      ['other', false, false, 0, 4, 20]
    ]);
    expect(comparisons[1]!.interval!.upper).toBeLessThan(0);
  });

  it('distinguishes a configuration only when the interval excludes zero and p < 0.05', () => {
    const values = paired(14, 0, 0.25);
    const scores: ConfigurationScores[] = [
      { id: 'hybrid', values: values.map(v => ({ questionId: v.questionId, cluster: v.cluster, value: v.value })) },
      { id: 'bm25', values: values.map(v => ({ questionId: v.questionId, cluster: v.cluster, value: v.leader })) }
    ];
    const [, bm25] = compareWithLeader(scores, { seed: 7, resamples: 2000 });
    expect(bm25).toMatchObject({ distinguished: true, worse: 14, tied: 10 });
    expect(bm25!.signP).toBeLessThan(0.05);
    expect(() => compareWithLeader([scores[0]!, { id: 'short', values: scores[1]!.values.slice(2) }], { seed: 1 })).toThrow(/same questions/);
  });
});

describe('bootstrap-t interval', () => {
  // One question per cluster, so the pair difference is the question's difference
  const fromDifferences = (differences: readonly number[]): PairedValue[] => differences.map((d, i) => ({ questionId: `q${i}`, cluster: `c${i}`, value: d, leader: 0 }));

  it('approaches the t interval for a large symmetric sample (known value)', () => {
    // 200 differences spread evenly over [-1, 1] around 0.1: mean 0.1, sd 0.5788, se 0.040927
    const differences = Array.from({ length: 200 }, (_, i) => 0.1 + (i - 99.5) / 100);
    const interval = pairedClusterBootstrap(fromDifferences(differences), { seed: 11 });
    expect(interval.method).toBe('paired cluster bootstrap-t');
    expect(interval.difference).toBeCloseTo(0.1, 12);
    expect(interval.standardError).toBeCloseTo(0.040927, 6);
    // t(0.975, 199) = 1.972: the t interval is 0.1 -/+ 0.0807, and the bootstrap-t agrees within a few per cent
    expect(interval.lower).toBeCloseTo(0.1 - 1.972 * 0.040927, 2);
    expect(interval.upper).toBeCloseTo(0.1 + 1.972 * 0.040927, 2);
    expect(interval.degenerate).toBe(0);
  });

  it('computes t from the resampled standard error: [mean - q(0.975) se, mean - q(0.025) se]', () => {
    // Two pairs, differences 0 and 1: a resample is {0,0}, {1,1} (se 0, degenerate) or {0,1} (t = 0),
    // so q(0.025) is minus infinity, q(0.975) plus infinity, and the interval is unbounded both ways
    const interval = pairedClusterBootstrap(fromDifferences([0, 1]), { seed: 5, resamples: 1000 });
    expect(interval.difference).toBe(0.5);
    expect(interval.standardError).toBeCloseTo(0.5, 12);
    expect(interval.degenerate).toBeGreaterThan(400);
    expect(interval.degenerate).toBeLessThan(600);
    expect(interval.lower).toBe(Number.NEGATIVE_INFINITY);
    expect(interval.upper).toBe(Number.POSITIVE_INFINITY);
  });

  it('collapses to the point when every pair has the same difference', () => {
    const interval = pairedClusterBootstrap(fromDifferences([0.25, 0.25, 0.25]), { seed: 1 });
    expect(interval).toMatchObject({ difference: 0.25, lower: 0.25, upper: 0.25, standardError: 0, degenerate: 0 });
  });

  it('is skewed where the percentile interval is not: a long right tail widens the upper bound', () => {
    const differences = [...Array.from({ length: 20 }, () => 0), 0.1, 0.1, 0.2, 1];
    const interval = pairedClusterBootstrap(fromDifferences(differences), { seed: 3 });
    expect(interval.upper - interval.difference).toBeGreaterThan(interval.difference - interval.lower);
  });
});

describe('leader', () => {
  it('treats means equal up to floating-point summation as a tie broken by the lower id', () => {
    const scores = (id: string, values: number[]): ConfigurationScores => ({ id, values: values.map((value, i) => ({ questionId: `q${i}`, cluster: `c${i >> 1}`, value })) });
    // 0.1 + 0.2 + 0.3 and 0.3 + 0.2 + 0.1 differ in the last bit
    const b = scores('b', [0.1, 0.2, 0.3, 0]);
    const a = scores('a', [0.3, 0.2, 0.1, 0]);
    expect(b.values.reduce((s, v) => s + v.value, 0)).toBeGreaterThan(a.values.reduce((s, v) => s + v.value, 0));
    const comparisons = compareWithLeader([b, a], { seed: 1, resamples: 100 });
    expect(comparisons.map(c => [c.id, c.leader])).toEqual([
      ['b', false],
      ['a', true]
    ]);
    expect(compareWithLeader([b, scores('a', [0.3, 0.2, 0.1, 0.1])], { seed: 1, resamples: 100 }).find(c => c.leader)!.id).toBe('a');
    expect(compareWithLeader([scores('a', [0, 0, 0, 0]), scores('b', [0, 0, 0, 0.1])], { seed: 1, resamples: 100 }).find(c => c.leader)!.id).toBe('b');
    expect(() => compareWithLeader([scores('a', []), b], { seed: 1 })).toThrow(/no value/);
  });
});

describe('selection and intervals', () => {
  it('selects one undistinguished configuration by simplicity, then latency, then id', () => {
    const comparisons = [
      { id: 'hybrid-rerank', mean: 0.8, leader: true, interval: null, signP: null, distinguished: false, better: 0, worse: 0, tied: 0 },
      { id: 'hybrid', mean: 0.78, leader: false, interval: null, signP: 0.5, distinguished: false, better: 1, worse: 2, tied: 21 },
      { id: 'bm25', mean: 0.5, leader: false, interval: null, signP: 0.001, distinguished: true, better: 0, worse: 12, tied: 12 }
    ];
    const order = [
      { id: 'bm25', simplicity: 0 },
      { id: 'hybrid', simplicity: 2, latencyMs: 300 },
      { id: 'hybrid-rerank', simplicity: 3, latencyMs: 700 }
    ];
    expect(selectConfiguration(comparisons, order)).toBe('hybrid');
    expect(selectConfiguration(comparisons, [{ id: 'hybrid', simplicity: 1, latencyMs: 900 }, { id: 'hybrid-rerank', simplicity: 1, latencyMs: 700 }])).toBe('hybrid-rerank');
    expect(() => selectConfiguration(comparisons, [{ id: 'bm25', simplicity: 0 }])).toThrow(/no eligible/);
  });

  it('computes Wilson intervals: an observed zero in ten has an upper bound near thirty per cent', () => {
    const zero = wilsonInterval(0, 10);
    expect(zero.rate).toBe(0);
    expect(zero.lower).toBe(0);
    expect(zero.upper).toBeCloseTo(0.2775, 4);
    const some = wilsonInterval(5, 10);
    expect(some.lower).toBeCloseTo(0.2366, 4);
    expect(some.upper).toBeCloseTo(0.7634, 4);
  });

  it('draws seeded uniforms in [0, 1) and interpolates quantiles', () => {
    const random = seededRandom(3);
    const draws = Array.from({ length: 1000 }, random);
    expect(draws.every(x => x >= 0 && x < 1)).toBe(true);
    expect(seededRandom(3)()).toBe(draws[0]);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([5], 0.95)).toBe(5);
  });
});
