// The decision rule (architecture.md, Section 10.3), fixed before any result is examined. The
// configuration with the highest primary metric is the leader. Every other configuration gets a paired
// cluster bootstrap-t interval of its difference from the leader (10,000 resamples of complete
// cross-lingual pairs) and the counts of pairs better, worse and tied. It counts as distinguished
// from the leader only when the interval excludes zero and the exact two-sided sign test on the
// untied pairs gives p < 0.05. From the undistinguished set one configuration is selected by a
// simplicity order of the common base, then measured latency, then configuration id.

export const BOOTSTRAP_RESAMPLES = 10_000;
export const ALPHA = 0.05;

// mulberry32: a small seeded generator, so a recorded seed reproduces every interval
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Linear interpolation between order statistics (type 7)
export function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

// One paired observation: the metric of a question under the configuration and under the leader
export interface PairedValue {
  questionId: string;
  // The cross-lingual pair the question belongs to; the unit of resampling
  cluster: string;
  value: number;
  leader: number;
}

export interface ClusterDifference {
  cluster: string;
  // Sum of the per-question differences, and the number of questions
  sum: number;
  count: number;
}

export function clusterDifferences(values: readonly PairedValue[]): ClusterDifference[] {
  const byCluster = new Map<string, ClusterDifference>();
  for (const v of values) {
    const entry = byCluster.get(v.cluster) ?? { cluster: v.cluster, sum: 0, count: 0 };
    entry.sum += v.value - v.leader;
    entry.count += 1;
    byCluster.set(v.cluster, entry);
  }
  return [...byCluster.values()].sort((x, y) => (x.cluster < y.cluster ? -1 : x.cluster > y.cluster ? 1 : 0));
}

// The interval method recorded beside every interval: the studentised (bootstrap-t) interval of
// the mean pair difference (student's decision, 24 Oct 2026; it replaced the plain percentile
// interval, whose coverage is poor for a skewed mean over few clusters)
export const INTERVAL_METHOD = 'paired cluster bootstrap-t';

export interface BootstrapInterval {
  // Mean per-question difference, configuration minus leader, as the mean of the pair means
  difference: number;
  lower: number;
  upper: number;
  resamples: number;
  method: typeof INTERVAL_METHOD;
  // Standard error of the mean pair difference in the original sample
  standardError: number;
  // Resamples whose pairs all had the same difference, so their standard error is zero; their t is
  // taken as plus or minus infinity by the sign of their mean minus the observed mean (zero when the
  // two are equal), which widens the interval rather than dropping them
  degenerate: number;
}

// The mean and the standard error (sd / sqrt(n), sd with n - 1) of a list of pair differences
function meanAndError(values: ArrayLike<number>): { mean: number; se: number } {
  const n = values.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += values[i]!;
  const mean = sum / n;
  if (n < 2) return { mean, se: 0 };
  let squares = 0;
  for (let i = 0; i < n; i++) squares += (values[i]! - mean) ** 2;
  return { mean, se: Math.sqrt(squares / (n - 1) / n) };
}

// Below this a standard error counts as zero, so floating-point noise never yields a huge t
const ZERO_ERROR = 1e-12;

// Bootstrap-t interval of the mean pair difference, resampling complete clusters with replacement:
// each resample gives t* = (mean* - mean) / se*, and the interval is
// [mean - q(1 - a/2) se, mean - q(a/2) se] with se of the original sample. When the original pairs
// all have the same difference, se is zero and the interval is that point; the sign test still
// decides together with it.
export function pairedClusterBootstrap(values: readonly PairedValue[], options: { resamples?: number; seed: number; level?: number }): BootstrapInterval {
  const clusters = clusterDifferences(values);
  const resamples = options.resamples ?? BOOTSTRAP_RESAMPLES;
  const level = options.level ?? 1 - ALPHA;
  if (clusters.length === 0) return { difference: Number.NaN, lower: Number.NaN, upper: Number.NaN, resamples, method: INTERVAL_METHOD, standardError: Number.NaN, degenerate: 0 };
  const differences = clusters.map(c => c.sum / c.count);
  const observed = meanAndError(differences);
  if (observed.se <= ZERO_ERROR) return { difference: observed.mean, lower: observed.mean, upper: observed.mean, resamples, method: INTERVAL_METHOD, standardError: 0, degenerate: 0 };
  const random = seededRandom(options.seed);
  const draw = new Float64Array(differences.length);
  const t = new Float64Array(resamples);
  let degenerate = 0;
  for (let r = 0; r < resamples; r++) {
    for (let i = 0; i < differences.length; i++) draw[i] = differences[Math.floor(random() * differences.length)]!;
    const sample = meanAndError(draw);
    const shift = sample.mean - observed.mean;
    if (sample.se <= ZERO_ERROR) {
      degenerate++;
      t[r] = Math.abs(shift) <= ZERO_ERROR ? 0 : shift > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    } else {
      t[r] = shift / sample.se;
    }
  }
  const sorted = Array.from(t).sort((x, y) => x - y);
  const tail = (1 - level) / 2;
  return {
    difference: observed.mean,
    lower: observed.mean - tQuantile(sorted, 1 - tail) * observed.se,
    upper: observed.mean - tQuantile(sorted, tail) * observed.se,
    resamples,
    method: INTERVAL_METHOD,
    standardError: observed.se,
    degenerate
  };
}

// The type 7 quantile, except that an infinite order statistic is returned as it is instead of
// being interpolated into NaN
function tQuantile(sorted: readonly number[], p: number): number {
  const h = (sorted.length - 1) * p;
  const lo = sorted[Math.floor(h)]!;
  const hi = sorted[Math.ceil(h)]!;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return h - Math.floor(h) < 0.5 || lo === hi ? lo : hi;
  return lo + (h - Math.floor(h)) * (hi - lo);
}

export interface PairCounts {
  better: number;
  worse: number;
  tied: number;
}

// A pair is better when its summed difference is above zero, worse below, tied at zero
export function pairCounts(values: readonly PairedValue[], tolerance = 1e-12): PairCounts {
  const counts = { better: 0, worse: 0, tied: 0 };
  for (const c of clusterDifferences(values)) {
    if (c.sum > tolerance) counts.better++;
    else if (c.sum < -tolerance) counts.worse++;
    else counts.tied++;
  }
  return counts;
}

// Exact two-sided sign test on the untied pairs: p = min(1, 2 P(X <= min(better, worse))), X ~ Bin(n, 1/2)
export function signTest(better: number, worse: number): number {
  const n = better + worse;
  if (n === 0) return 1;
  const k = Math.min(better, worse);
  let tail = 0;
  let coefficient = 1;
  for (let i = 0; i <= k; i++) {
    if (i > 0) coefficient = (coefficient * (n - i + 1)) / i;
    tail += coefficient;
  }
  return Math.min(1, (2 * tail) / 2 ** n);
}

export interface ConfigurationScores {
  id: string;
  // Per-question values of the primary metric
  values: ReadonlyArray<{ questionId: string; cluster: string; value: number }>;
}

export interface Comparison extends PairCounts {
  id: string;
  mean: number;
  leader: boolean;
  interval: BootstrapInterval | null;
  signP: number | null;
  distinguished: boolean;
}

export function compareWithLeader(configurations: readonly ConfigurationScores[], options: { seed: number; resamples?: number; tolerance?: number }): Comparison[] {
  if (configurations.length === 0) return [];
  const means = configurations.map(c => ({ id: c.id, mean: c.values.reduce((s, v) => s + v.value, 0) / c.values.length }));
  // The leader is the highest mean; means within the tolerance of it are tied (the order of a
  // floating-point sum must not decide), and a tie goes to the lower configuration id, as chooseK does
  for (const m of means) if (!Number.isFinite(m.mean)) throw new Error(`${m.id} has no value to compare`);
  const tolerance = options.tolerance ?? 1e-12;
  const best = Math.max(...means.map(m => m.mean));
  const leader = means.filter(m => best - m.mean <= tolerance).sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))[0]!;
  const leaderValues = new Map(configurations.find(c => c.id === leader.id)!.values.map(v => [v.questionId, v.value]));

  return configurations.map((config, i) => {
    const mean = means[i]!.mean;
    if (config.id === leader.id) return { id: config.id, mean, leader: true, interval: null, signP: null, distinguished: false, better: 0, worse: 0, tied: 0 };
    const paired = config.values.map(v => {
      const leaderValue = leaderValues.get(v.questionId);
      if (leaderValue === undefined) throw new Error(`question ${v.questionId} of ${config.id} has no value under the leader ${leader.id}`);
      return { ...v, leader: leaderValue };
    });
    if (paired.length !== leaderValues.size) throw new Error(`${config.id} and the leader ${leader.id} were not run on the same questions`);
    const interval = pairedClusterBootstrap(paired, { seed: options.seed, ...(options.resamples && { resamples: options.resamples }) });
    const counts = pairCounts(paired);
    const signP = signTest(counts.better, counts.worse);
    const excludesZero = interval.lower > 0 || interval.upper < 0;
    return { id: config.id, mean, leader: false, interval, signP, distinguished: excludesZero && signP < ALPHA, ...counts };
  });
}

export interface SelectionCandidate {
  id: string;
  // Position in the simplicity order, lower is simpler
  simplicity: number;
  latencyMs?: number | null;
}

// Selects exactly one configuration among the leader and those not distinguished from it
export function selectConfiguration(comparisons: readonly Comparison[], candidates: readonly SelectionCandidate[]): string {
  const eligible = new Set(comparisons.filter(c => c.leader || !c.distinguished).map(c => c.id));
  const pool = candidates.filter(c => eligible.has(c.id));
  if (pool.length === 0) throw new Error('no eligible configuration to select');
  pool.sort(
    (x, y) =>
      x.simplicity - y.simplicity ||
      (x.latencyMs ?? Number.POSITIVE_INFINITY) - (y.latencyMs ?? Number.POSITIVE_INFINITY) ||
      (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)
  );
  return pool[0]!.id;
}

// Wilson score interval of a proportion, for the false-accept and false-refuse rates of the refusal
// check, with the number of independent information needs as n (architecture.md, Section 10.3): the
// refusal questions for the false accepts, and the answerable pairs for the false refusals (24 in
// the evaluation split, not its 48 answerable questions, whose two languages ask one need). The
// per-question rate of false refusals is reported as a descriptive figure without an interval
// (calibration.ts).
export function wilsonInterval(successes: number, n: number, z = 1.959963984540054): { rate: number; lower: number; upper: number } {
  if (n === 0) return { rate: Number.NaN, lower: Number.NaN, upper: Number.NaN };
  const p = successes / n;
  const denominator = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denominator;
  return { rate: p, lower: Math.max(0, centre - half), upper: Math.min(1, centre + half) };
}
