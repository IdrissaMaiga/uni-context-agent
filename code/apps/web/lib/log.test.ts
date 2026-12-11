import { afterEach, describe, expect, it } from 'vitest';
import { createLogger, isRequestId, requestIdOf, requestLogger, setLogSink, type LogLevel } from './log.ts';

function capture() {
  const lines: Array<{ level: LogLevel; record: Record<string, unknown> }> = [];
  setLogSink((level, line) => lines.push({ level, record: JSON.parse(line) as Record<string, unknown> }));
  return lines;
}

afterEach(() => setLogSink(null));

describe('logger', () => {
  it('writes one JSON line with the time, level, event, request id and fields', () => {
    const lines = capture();
    const logger = createLogger({ requestId: '018f6f9e-1111-7222-8333-444455556666', now: () => new Date('2026-10-19T10:00:00Z') });
    logger.info('chat_answer', { status: 200, latencyMs: 12, skipped: undefined });
    expect(lines).toEqual([
      {
        level: 'info',
        record: { at: '2026-10-19T10:00:00.000Z', level: 'info', event: 'chat_answer', requestId: '018f6f9e-1111-7222-8333-444455556666', status: 200, latencyMs: 12 }
      }
    ]);
  });

  it('keeps an error to its name and message, and a field cannot overwrite the frame', () => {
    const lines = capture();
    const error = new Error('connect ECONNREFUSED');
    createLogger({ requestId: 'r' }).with({ route: 'health' }).error('probe_failed', { error, event: 'forged', requestId: 'forged' });
    expect(lines[0]!.level).toBe('error');
    expect(lines[0]!.record).toMatchObject({ event: 'probe_failed', requestId: 'r', route: 'health', error: { name: 'Error', message: 'connect ECONNREFUSED' } });
    expect(JSON.stringify(lines[0]!.record)).not.toContain('stack');
  });

  it('reads the request id the proxy set, and replaces anything that is not a UUID', () => {
    const id = '018f6f9e-1111-7222-8333-444455556666';
    expect(requestIdOf(new Headers({ 'x-request-id': id }))).toBe(id);
    const forged = requestIdOf(new Request('http://localhost/x', { headers: { 'x-request-id': 'not-an-id; level=error' } }));
    expect(isRequestId(forged)).toBe(true);
    expect(isRequestId(requestIdOf(new Headers()))).toBe(true);
    const lines = capture();
    requestLogger(new Headers({ 'x-request-id': id }), { route: 'login' }).warn('limited');
    expect(lines[0]!.record).toMatchObject({ requestId: id, route: 'login', event: 'limited' });
  });
});
