import { describe, expect, it } from 'vitest';
import { latencyCallsCsv, latencyMarkdown, latencyMedians, latencyQueries, latencyReport, latencySchedule, type LatencyCall } from './latency.ts';
import { parseLatencyFile } from './runs.ts';

describe('latency session', () => {
  it('makes one cold call per arm, then interleaves the arms round by round over every query', () => {
    const schedule = latencySchedule(['bm25', 'hybrid'], ['q1', 'q2'], 2);
    expect(schedule.slice(0, 2)).toEqual([
      { arm: 'bm25', query: 'q1', round: 0, cold: true },
      { arm: 'hybrid', query: 'q1', round: 0, cold: true }
    ]);
    expect(schedule.slice(2).map(c => `${c.round}:${c.query}:${c.arm}`)).toEqual(['1:q1:bm25', '1:q1:hybrid', '1:q2:hybrid', '1:q2:bm25', '2:q1:bm25', '2:q1:hybrid', '2:q2:hybrid', '2:q2:bm25']);
    // Every arm runs every query once per round
    const five = latencySchedule(['a', 'b', 'c'], ['q1', 'q2', 'q3', 'q4'], 5);
    expect(five).toHaveLength(3 + 3 * 4 * 5);
    for (const arm of ['a', 'b', 'c']) expect(five.filter(c => c.arm === arm && !c.cold)).toHaveLength(20);
    expect(() => latencySchedule([], ['q1'])).toThrow(/at least one arm/);
    expect(() => latencySchedule(['a', 'a'], ['q1'])).toThrow(/same name/);
  });

  it('takes the per-query median of the warm calls, keeps the cold call apart, and writes the medians compare reads', () => {
    const schedule = latencySchedule(['bm25', 'hybrid'], ['q1', 'q2'], 3);
    // The cold calls are slow; the warm calls of hybrid take 100 ms more than those of bm25
    const calls: LatencyCall[] = schedule.map((slot, i) => ({
      ...slot,
      order: i + 1,
      startedAt: 't',
      ms: slot.cold ? 5000 : (slot.arm === 'bm25' ? 50 : 150) + slot.round + (slot.query === 'q2' ? 10 : 0),
      ok: !(slot.arm === 'hybrid' && slot.round === 3 && slot.query === 'q2'),
      error: null
    }));
    const report = latencyReport(calls);
    const bm25 = report.find(arm => arm.arm === 'bm25')!;
    expect(bm25.perQuery.map(q => [q.query, q.median, q.calls])).toEqual([
      ['q1', 52, 3],
      ['q2', 62, 3]
    ]);
    expect(bm25.cold).toEqual([{ query: 'q1', ms: 5000, ok: true }]);
    expect(bm25.distribution.median).toBe(57);
    const hybrid = report.find(arm => arm.arm === 'hybrid')!;
    expect(hybrid.failures).toBe(1);
    expect(hybrid.perQuery.find(q => q.query === 'q2')!.median).toBe(161.5);
    const medians = latencyMedians(report);
    expect(parseLatencyFile(JSON.stringify(medians))).toEqual(new Map([['bm25', 57], ['hybrid', 156.75]]));
    expect(latencyCallsCsv(calls).split('\n')[0]).toBe('order,arm,query,round,cold,started_at,ms,ok,error');
    const markdown = latencyMarkdown({ date: 'd', startedAt: 's', finishedAt: 'f', machine: 'm', repeats: 3, queries: 2, arms: [{ arm: 'bm25', directory: 'x', configuration: 'c', servedBy: [] }] }, report);
    expect(markdown).toContain('| bm25 | 2 | 57 |');
    expect(markdown).toContain('2 queries, the answerable questions only; the refusal and personal-form questions are left out');
    expect(markdown).toContain('| hybrid (1 failed calls) |');
    expect(markdown).toContain('| bm25 | 5000 |');
  });

  it('times the answerable questions only', () => {
    expect(latencyQueries([{ id: 'P01-hu', set: 'answerable' }, { id: 'R01', set: 'refusal' }, { id: 'F01', set: 'personal' }]).map(q => q.id)).toEqual(['P01-hu']);
  });

  it('gives no median to an arm whose every call failed', () => {
    const calls: LatencyCall[] = latencySchedule(['a'], ['q1'], 1).map((slot, i) => ({ ...slot, order: i + 1, startedAt: 't', ms: Number.NaN, ok: false, error: 'x' }));
    expect(() => latencyMedians(latencyReport(calls))).toThrow(/no call of a succeeded/);
  });
});
