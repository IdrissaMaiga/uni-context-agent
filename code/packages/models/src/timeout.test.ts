import { APICallError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelRequestTimeoutError, withRequestTimeout } from './index.ts';

// The per-request timeout under fake timers: no request leaves the machine and no test waits

// A fetch that never answers; it rejects with the abort reason when its signal fires, as undici does
function hangingFetch() {
  let calls = 0;
  const fetchFn: typeof fetch = (_input, init) => {
    calls += 1;
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
  };
  return { fetchFn, calls: () => calls };
}

// A response whose body the test feeds chunk by chunk
function fedResponse() {
  const encoder = new TextEncoder();
  let push: (chunk: string) => void = () => undefined;
  let finish: () => void = () => undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      push = chunk => controller.enqueue(encoder.encode(chunk));
      finish = () => controller.close();
    }
  });
  const fetchFn: typeof fetch = async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  return { fetchFn, push: (chunk: string) => push(chunk), finish: () => finish() };
}

const URL_UNDER_TEST = 'https://openrouter.test/api/v1/embeddings';

describe('request timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('aborts a request that is never answered, with a retryable error that names the timeout', async () => {
    const { fetchFn, calls } = hangingFetch();
    const bounded = withRequestTimeout(fetchFn, 100);
    let settled = false;
    const outcome = bounded(URL_UNDER_TEST, { method: 'POST', body: '{}' }).then(
      () => null,
      (error: unknown) => {
        settled = true;
        return error as Error;
      }
    );

    await vi.advanceTimersByTimeAsync(99);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await outcome;

    expect(error).toBeInstanceOf(ModelRequestTimeoutError);
    expect(error?.name).toBe('ModelRequestTimeoutError');
    expect(error?.message).toBe(`the request to ${URL_UNDER_TEST} timed out after 100 ms waiting for the response`);
    // Retryable for the AI SDK's policy, and not an abort, which that policy would rethrow unretried
    expect(APICallError.isInstance(error)).toBe(true);
    expect((error as ModelRequestTimeoutError).isRetryable).toBe(true);
    expect((error as ModelRequestTimeoutError).phase).toBe('response');
    expect(calls()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the abort of the caller as it is and drops its timer', async () => {
    const { fetchFn } = hangingFetch();
    const bounded = withRequestTimeout(fetchFn, 100);
    const caller = new AbortController();
    const outcome = bounded(URL_UNDER_TEST, { signal: caller.signal }).then(
      () => null,
      (error: unknown) => error as Error
    );
    await vi.advanceTimersByTimeAsync(10);
    caller.abort();
    const error = await outcome;
    expect(error?.name).toBe('AbortError');
    expect(error).not.toBeInstanceOf(ModelRequestTimeoutError);
    expect(vi.getTimerCount()).toBe(0);

    // A signal aborted before the call never sends the request
    const late = hangingFetch();
    const aborted = new AbortController();
    aborted.abort();
    await expect(withRequestTimeout(late.fetchFn, 100)(URL_UNDER_TEST, { signal: aborted.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('leaves a request answered in time alone', async () => {
    const fetchFn: typeof fetch = async (_input, init) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response('{"ok":true}', { status: 201, statusText: 'Created', headers: { 'content-type': 'application/json', 'x-served': 'DeepInfra' } });
    };
    const response = await withRequestTimeout(fetchFn, 100)(URL_UNDER_TEST, { method: 'POST' });
    expect(response.status).toBe(201);
    expect(response.statusText).toBe('Created');
    expect(response.headers.get('x-served')).toBe('DeepInfra');
    expect(await response.json()).toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);

    const empty = await withRequestTimeout(async () => new Response(null, { status: 204 }), 100)(URL_UNDER_TEST);
    expect(empty.status).toBe(204);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cuts a stream that stalls between two chunks, not one that keeps arriving', async () => {
    const { fetchFn, push } = fedResponse();
    const response = await withRequestTimeout(fetchFn, 100)(URL_UNDER_TEST);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();

    push('data: a\n\n');
    expect(decoder.decode((await reader.read()).value)).toBe('data: a\n\n');
    await vi.advanceTimersByTimeAsync(60);
    push('data: b\n\n');
    await vi.advanceTimersByTimeAsync(60);
    // 120 ms since the headers, but no gap longer than the timeout
    expect(decoder.decode((await reader.read()).value)).toBe('data: b\n\n');

    const pending = reader.read().then(
      () => null,
      (error: unknown) => error as Error
    );
    await vi.advanceTimersByTimeAsync(100);
    const error = await pending;
    expect(error).toBeInstanceOf(ModelRequestTimeoutError);
    expect(error?.message).toBe(`the request to ${URL_UNDER_TEST} timed out after 100 ms waiting for the next chunk of the response`);
    expect((error as ModelRequestTimeoutError).phase).toBe('stream');
    // The name the AI SDK's stream reader passes through unchanged; nothing retries inside a stream
    expect(error?.name).toBe('TimeoutError');
    expect((error as ModelRequestTimeoutError).isRetryable).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('drops the timer when the stream ends or the reader cancels', async () => {
    const steady = fedResponse();
    const response = await withRequestTimeout(steady.fetchFn, 100)(URL_UNDER_TEST);
    steady.push('x');
    steady.finish();
    expect(await response.text()).toBe('x');
    expect(vi.getTimerCount()).toBe(0);

    const cancelled = fedResponse();
    const other = await withRequestTimeout(cancelled.fetchFn, 100)(URL_UNDER_TEST);
    expect(vi.getTimerCount()).toBe(1);
    await other.body!.cancel();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('refuses a timeout that is not a positive number of milliseconds', () => {
    const { fetchFn } = hangingFetch();
    expect(() => withRequestTimeout(fetchFn, 0)).toThrow(/positive number of milliseconds/);
    expect(() => withRequestTimeout(fetchFn, Number.NaN)).toThrow(/positive number of milliseconds/);
  });
});
