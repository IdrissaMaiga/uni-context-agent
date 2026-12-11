import { APICallError } from 'ai';

// The per-request timeout of every model adapter (architecture.md, Section 7.1). The hosted
// endpoints answer in seconds, and a connection that hangs would otherwise wait for the operating
// system's socket timeout and hang a build or a latency session with it (dry run of 19 October).
// The timer bounds the wait for the response headers and then, once they are in, the gap between
// two chunks of the body. A call answered as one body (embeddings, rerank, OCR) is therefore bounded
// as a whole, to within the download of the body; a streamed answer (generation) is cut only when
// it stalls, not when it is long. The timer is composed with the signal the caller passes: an abort
// by the caller keeps its own error, and only the timer raises the error below.
//
// While the response is awaited, the error is an APICallError marked retryable, not an abort: the
// AI SDK's retry policy rethrows an abort at once but counts a retryable error as a failed attempt,
// so a timed-out attempt is retried within the maxRetries of the call and no further; the rerank
// adapter's own loop treats it the same way. Inside the stream there is no retry, and the SDK's
// stream reader passes an error named TimeoutError (its own name for a chunk timeout) through to
// the caller unchanged but wraps any other, so the stream phase carries that name.

export type TimeoutPhase = 'response' | 'stream';

export class ModelRequestTimeoutError extends APICallError {
  readonly timeoutMs: number;
  readonly phase: TimeoutPhase;

  constructor({ url, timeoutMs, phase }: { url: string; timeoutMs: number; phase: TimeoutPhase }) {
    super({
      message: `the request to ${url} timed out after ${timeoutMs} ms ${phase === 'response' ? 'waiting for the response' : 'waiting for the next chunk of the response'}`,
      url,
      requestBodyValues: undefined,
      isRetryable: phase === 'response'
    });
    this.name = phase === 'stream' ? 'TimeoutError' : 'ModelRequestTimeoutError';
    this.timeoutMs = timeoutMs;
    this.phase = phase;
  }
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

// The limits of the model calls a student waits for (the query embedding and the reranking of the
// chat and of the public API): one retry and a 20 s timeout per attempt, so that an endpoint that
// hangs ends the request in well under a minute instead of after six attempts of 60 s. The batch
// jobs of the worker and the evaluation keep the adapters' defaults (five retries, 60 s).
export const INTERACTIVE_MODEL_LIMITS = { maxRetries: 1, timeoutMs: 20_000 } as const;

// The global fetch, looked up at call time so that a test can stub it
export const globalFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

// A fetch whose every call is bounded by the timeout described above. The timer runs on the global
// setTimeout, so fake timers drive it in tests.
export function withRequestTimeout(fetchFn: typeof fetch, timeoutMs: number): typeof fetch {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error(`the request timeout must be a positive number of milliseconds, got ${timeoutMs}`);

  return async (input, init) => {
    const url = requestUrl(input);
    const callerSignal = init?.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
    const controller = new AbortController();
    let timedOut: ModelRequestTimeoutError | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const clear = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const arm = (phase: TimeoutPhase) => {
      clear();
      timer = setTimeout(() => {
        timedOut = new ModelRequestTimeoutError({ url, timeoutMs, phase });
        controller.abort(timedOut);
      }, timeoutMs);
    };
    const forward = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) forward();
    else callerSignal?.addEventListener('abort', forward, { once: true });
    const release = () => {
      clear();
      callerSignal?.removeEventListener('abort', forward);
    };
    // Rejects with the reason of the abort, so that a fetch which ignores the signal is left behind
    const aborted = new Promise<never>((_, reject) => {
      if (controller.signal.aborted) reject(controller.signal.reason as unknown);
      else controller.signal.addEventListener('abort', () => reject(controller.signal.reason as unknown), { once: true });
    });
    aborted.catch(() => undefined);

    arm('response');
    let response: Response;
    try {
      response = await Promise.race([fetchFn(input, { ...init, signal: controller.signal }), aborted]);
    } catch (error) {
      release();
      throw timedOut ?? error;
    }
    if (!response.body) {
      release();
      return response;
    }

    // The body is read through a stream that re-arms the timer on every chunk it takes from the
    // source; an abort cancels the source, so the pending read returns and the error is raised
    // whatever the source does
    const reader = response.body.getReader();
    controller.signal.addEventListener('abort', () => void reader.cancel(controller.signal.reason).catch(() => undefined), { once: true });
    arm('stream');
    const body = new ReadableStream<Uint8Array>({
      async pull(stream) {
        let next: Awaited<ReturnType<typeof reader.read>>;
        try {
          next = await reader.read();
        } catch (error) {
          release();
          throw timedOut ?? error;
        }
        if (controller.signal.aborted) {
          release();
          throw timedOut ?? (controller.signal.reason as unknown);
        }
        if (next.done) {
          release();
          stream.close();
          return;
        }
        arm('stream');
        stream.enqueue(next.value);
      },
      cancel(reason) {
        release();
        return reader.cancel(reason);
      }
    });
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}
