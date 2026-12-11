import { toCsv } from './report.ts';
import { aggregate, distributionRow, DISTRIBUTION_HEADER, interleavedOrder, ms, perQueryMedians, type Distribution, type QueryMedian } from './rerank-timing.ts';

// The dedicated latency session (docs/evaluation-method.md, section 5; architecture.md, Section 10.3): all
// arms of one comparison in the same session, each query repeated five times, the arms interleaved
// so that a drift in provider latency does not fall on one arm, the per-query median taken before
// aggregation, and the report giving median, interquartile range and p95. The first call of each
// arm is a cold call, made once before the repeats and labelled apart; it never enters a median.
// The medians it writes are the file `evaluate compare --latency` reads. Nothing here calls a model
// or the database.

export const LATENCY_REPEATS = 5;

// The queries of the session: the answerable questions only, as Section 10.3 measures the latency
// of the answers the system gives; the refusal and personal-form questions are left out
export const LATENCY_QUESTIONS = 'the answerable questions only; the refusal and personal-form questions are left out (architecture.md, Section 10.3)';
export const latencyQueries = <T extends { set: string }>(questions: readonly T[]): T[] => questions.filter(question => question.set === 'answerable');

export interface ScheduledCall {
  arm: string;
  query: string;
  // 0 for the cold call, then the 1-based round
  round: number;
  cold: boolean;
}

// One cold call per arm on the first query, then round after round of every query (interleavedOrder
// of the reranker timing), with the arms of each query in an order rotated by one at every slot, so
// that no arm always runs first after another
export function latencySchedule(arms: readonly string[], queries: readonly string[], repeats: number = LATENCY_REPEATS): ScheduledCall[] {
  if (arms.length === 0 || queries.length === 0) throw new Error('a latency session needs at least one arm and one query');
  if (new Set(arms).size !== arms.length) throw new Error('two arms of the latency session have the same name');
  const calls: ScheduledCall[] = arms.map(arm => ({ arm, query: queries[0]!, round: 0, cold: true }));
  interleavedOrder(queries.length, repeats).forEach((slot, i) => {
    for (let a = 0; a < arms.length; a++) calls.push({ arm: arms[(a + i) % arms.length]!, query: queries[slot.query]!, round: slot.round, cold: false });
  });
  return calls;
}

export interface LatencyCall extends ScheduledCall {
  order: number;
  startedAt: string;
  ms: number;
  ok: boolean;
  error: string | null;
}

export interface ArmLatency {
  arm: string;
  // Over the per-query medians of the warm calls
  distribution: Distribution;
  perQuery: QueryMedian[];
  cold: Array<{ query: string; ms: number; ok: boolean }>;
  calls: number;
  failures: number;
}

export function latencyReport(calls: readonly LatencyCall[]): ArmLatency[] {
  const arms = [...new Set(calls.map(call => call.arm))];
  return arms.map(arm => {
    const own = calls.filter(call => call.arm === arm);
    const warm = own.filter(call => !call.cold);
    const perQuery = perQueryMedians(warm.map(call => ({ query: call.query, round: call.round, ok: call.ok, ms: call.ms })));
    return {
      arm,
      distribution: aggregate(perQuery),
      perQuery,
      cold: own.filter(call => call.cold).map(call => ({ query: call.query, ms: call.ms, ok: call.ok })),
      calls: own.length,
      failures: own.filter(call => !call.ok).length
    };
  });
}

// The file compare reads: run name to the median of the per-query medians in ms
export function latencyMedians(report: readonly ArmLatency[]): Record<string, number> {
  return Object.fromEntries(
    report.map(arm => {
      if (!Number.isFinite(arm.distribution.median)) throw new Error(`no call of ${arm.arm} succeeded, so it has no median`);
      return [arm.arm, arm.distribution.median];
    })
  );
}

export function latencyCallsCsv(calls: readonly LatencyCall[]): string {
  return toCsv(
    ['order', 'arm', 'query', 'round', 'cold', 'started_at', 'ms', 'ok', 'error'],
    calls.map(c => [c.order, c.arm, c.query, c.round, c.cold, c.startedAt, Math.round(c.ms * 100) / 100, c.ok, c.error])
  );
}

export interface LatencySessionInfo {
  date: string;
  startedAt: string;
  finishedAt: string;
  machine: string;
  repeats: number;
  queries: number;
  // Per arm: the configuration and the endpoints that served its calls
  arms: Array<{ arm: string; directory: string; configuration: string; servedBy: string[] }>;
}

export function latencyMarkdown(info: LatencySessionInfo, report: readonly ArmLatency[]): string {
  return [
    `# Latency session of ${info.date}`,
    '',
    `Machine: ${info.machine}. Session from ${info.startedAt} to ${info.finishedAt}. ${info.queries} queries, ${LATENCY_QUESTIONS}, ${info.repeats} repeats each, the arms interleaved; per query the median of its repeats, then over the queries the median, the interquartile range and p95. The first call of each arm is a cold call, reported apart and never in a median.`,
    '',
    ...info.arms.map(a => `- ${a.arm} (${a.directory}): ${a.configuration}; served by ${a.servedBy.join(', ') || 'no named endpoint'}.`),
    '',
    ...DISTRIBUTION_HEADER,
    ...report.map(arm => distributionRow(`${arm.arm}${arm.failures > 0 ? ` (${arm.failures} failed calls)` : ''}`, arm.distribution)),
    '',
    '| Arm | Cold call (ms) |',
    '|---|---|',
    ...report.map(arm => `| ${arm.arm} | ${arm.cold.map(c => (c.ok ? ms(c.ms) : 'failed')).join(', ')} |`),
    ''
  ].join('\n');
}
