import { generateText, streamText } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { containsSecret, createGenerator, describeGenerator, GENERATION_SETTINGS, guardLanguageModel, ModelRequestTimeoutError, PayloadRefusedError } from './index.ts';

// The generator adapter against fake endpoints: no request leaves the machine and nothing is spent

function fakeEndpoint(reply: (body: any) => Response) {
  const requests: Array<{ url: string; headers: Headers; body: any }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body));
    requests.push({ url: String(input), headers: new Headers(init?.headers), body });
    return reply(body);
  };
  return { requests, fetchFn };
}

const completion = (content: string) =>
  new Response(
    JSON.stringify({
      id: 'gen-1',
      model: 'm',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    }),
    { headers: { 'content-type': 'application/json' } }
  );

// One server-sent event of a streamed chat completion
const chunk = (delta: object, finish: string | null) =>
  `data: ${JSON.stringify({ id: 'gen-1', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;

// A chat completion streamed as server-sent events, one chunk per piece
const streamed = (pieces: string[]) => {
  const body = [
    chunk({ role: 'assistant', content: '' }, null),
    ...pieces.map(piece => chunk({ content: piece }, null)),
    chunk({}, 'stop'),
    'data: [DONE]\n\n'
  ].join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
};


// A fetch that never answers; it rejects with the abort reason when its signal fires, as undici does
function hangingFetch() {
  let calls = 0;
  const fetchFn: typeof fetch = (_input, init) => {
    calls += 1;
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
  };
  return { fetchFn, calls: () => calls };
}

// A streamed completion the test feeds event by event
function fedStream() {
  const encoder = new TextEncoder();
  let push: (event: string) => void = () => undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      push = event => controller.enqueue(encoder.encode(event));
    }
  });
  const fetchFn: typeof fetch = async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  return { fetchFn, push: (event: string) => push(event) };
}

const openRouter = { backend: 'openrouter' as const, apiKey: 'sk-or-test', baseURL: 'https://openrouter.test/api/v1', model: 'qwen/qwen3-235b-a22b', provider: 'deepinfra/fp8' };
const local = { backend: 'openai-compatible' as const, baseURL: 'http://localhost:8080/v1', model: 'qwen3-32b' };

describe('generator adapter', () => {
  it('pins the provider on OpenRouter with fallbacks off, the routing policy and greedy settings', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => completion('Válasz [1].'));
    const generator = createGenerator(openRouter, { fetch: fetchFn });

    const result = await generateText({ model: generator.model, ...GENERATION_SETTINGS, prompt: 'Mikor van a vizsgaidőszak?' });

    expect(result.text).toBe('Válasz [1].');
    const [request] = requests;
    expect(request!.url).toBe('https://openrouter.test/api/v1/chat/completions');
    expect(request!.headers.get('authorization')).toBe('Bearer sk-or-test');
    expect(request!.body.model).toBe('qwen/qwen3-235b-a22b');
    expect(request!.body.temperature).toBe(0);
    expect(request!.body.seed).toBe(0);
    expect(request!.body.provider).toEqual({ data_collection: 'deny', zdr: true, order: ['deepinfra/fp8'], allow_fallbacks: false });
    expect(generator.description).toEqual({ backend: 'openrouter', model: 'qwen/qwen3-235b-a22b', provider: 'deepinfra/fp8' });
  });

  it('names several endpoints in order when the provider is a comma-separated list', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => completion('Válasz [1].'));
    const generator = createGenerator({ ...openRouter, provider: 'inceptron/fp8, near-ai/fp8' }, { fetch: fetchFn });

    await generateText({ model: generator.model, ...GENERATION_SETTINGS, prompt: 'Mikor van a vizsgaidőszak?' });

    expect(requests[0]!.body.provider).toEqual({ data_collection: 'deny', zdr: true, order: ['inceptron/fp8', 'near-ai/fp8'], allow_fallbacks: false });
  });

  it('streams from OpenRouter with the same routing policy', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => streamed(['The exam ', 'period starts on 14 December [1].']));
    const generator = createGenerator(openRouter, { fetch: fetchFn });

    const result = streamText({ model: generator.model, ...GENERATION_SETTINGS, prompt: 'When does the exam period start?' });
    let text = '';
    for await (const delta of result.textStream) text += delta;

    expect(text).toBe('The exam period starts on 14 December [1].');
    expect(requests[0]!.body.stream).toBe(true);
    expect(requests[0]!.body.provider).toMatchObject({ data_collection: 'deny', zdr: true, allow_fallbacks: false });
  });

  it('sends the same request to a local OpenAI-compatible server without the routing fields', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => completion('ok'));
    const generator = createGenerator(local, { fetch: fetchFn });

    await generateText({ model: generator.model, ...GENERATION_SETTINGS, prompt: 'q' });

    expect(requests[0]!.url).toBe('http://localhost:8080/v1/chat/completions');
    expect(requests[0]!.headers.get('authorization')).toBeNull();
    expect(requests[0]!.body.model).toBe('qwen3-32b');
    expect(requests[0]!.body.temperature).toBe(0);
    expect(requests[0]!.body.provider).toBeUndefined();
    expect(describeGenerator(local)).toEqual({ backend: 'openai-compatible', model: 'qwen3-32b', provider: 'local' });
  });

  it('fails visibly when no endpoint meets the routing policy', async () => {
    const { fetchFn } = fakeEndpoint(
      () => new Response(JSON.stringify({ error: { code: 404, message: 'No endpoints found matching your data policy' } }), { status: 404, headers: { 'content-type': 'application/json' } })
    );
    const generator = createGenerator(openRouter, { fetch: fetchFn });
    await expect(generateText({ model: generator.model, maxRetries: 0, prompt: 'q' })).rejects.toThrow(/data policy/);
  });
});

describe('payload guard', () => {
  const secrets = { tokens: ['eyJhbGciOi.token-of-the-link'], identifiers: ['SIMHB1'] };

  it('finds the token anywhere and the Neptun code as a whole word in any case', () => {
    expect(containsSecret('{"auth":"eyJhbGciOi.token-of-the-link"}', secrets)).toBe(true);
    expect(containsSecret('a kódom simhb1, mi a jegyem?', secrets)).toBe(true);
    expect(containsSecret('XSIMHB12 is another word', secrets)).toBe(false);
    expect(containsSecret('Mikor van a vizsgaidőszak?', secrets)).toBe(false);
    expect(containsSecret('anything', { tokens: [''], identifiers: [''] })).toBe(false);
  });

  it('refuses a request that holds the Neptun code of the linked student, before anything is sent', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => completion('ok'));
    const model = guardLanguageModel(createGenerator(openRouter, { fetch: fetchFn }).model, () => secrets);

    await expect(generateText({ model, maxRetries: 0, prompt: 'My Neptun code is SIMHB1, what are my grades?' })).rejects.toBeInstanceOf(PayloadRefusedError);
    expect(requests).toHaveLength(0);
  });

  it('refuses the bearer token inside a tool result as well', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => completion('ok'));
    const model = guardLanguageModel(createGenerator(openRouter, { fetch: fetchFn }).model, () => secrets);
    const messages = [
      { role: 'user' as const, content: 'What are my grades?' },
      { role: 'assistant' as const, content: [{ type: 'tool-call' as const, toolCallId: 'c1', toolName: 'get_grades', input: {} }] },
      { role: 'tool' as const, content: [{ type: 'tool-result' as const, toolCallId: 'c1', toolName: 'get_grades', output: { type: 'json' as const, value: { token: 'eyJhbGciOi.token-of-the-link' } } }] }
    ];

    await expect(generateText({ model, maxRetries: 0, messages })).rejects.toBeInstanceOf(PayloadRefusedError);
    expect(requests).toHaveLength(0);
  });

  it('lets a clean request through unchanged', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => completion('ok'));
    const model = guardLanguageModel(createGenerator(openRouter, { fetch: fetchFn }).model, () => secrets);
    const result = await generateText({ model, ...GENERATION_SETTINGS, prompt: 'What are my grades?' });
    expect(result.text).toBe('ok');
    expect(requests[0]!.body.provider).toMatchObject({ zdr: true });
  });
});

describe('generator timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('aborts a request whose response never starts, as one failed attempt of the retry policy', async () => {
    const { fetchFn, calls } = hangingFetch();
    const generator = createGenerator(openRouter, { fetch: fetchFn, timeoutMs: 100 });
    const outcome = generateText({ model: generator.model, maxRetries: 1, prompt: 'q' }).then(
      () => null,
      (error: unknown) => error as Error
    );

    await vi.advanceTimersByTimeAsync(100);
    expect(calls()).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls()).toBe(2);
    await vi.advanceTimersByTimeAsync(100);

    const error = await outcome;
    expect(error?.message).toMatch(/Failed after 2 attempts.*timed out after 100 ms waiting for the response/);
    expect(calls()).toBe(2);
    expect(vi.getTimerCount()).toBe(0);

    // Without retries the timeout error itself comes out
    const single = hangingFetch();
    const direct = generateText({ model: createGenerator(openRouter, { fetch: single.fetchFn, timeoutMs: 100 }).model, maxRetries: 0, prompt: 'q' }).then(
      () => null,
      (error: unknown) => error as Error
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(await direct).toBeInstanceOf(ModelRequestTimeoutError);
  });

  it('ends a stream that stalls between two chunks with the timeout, and leaves a steady one alone', async () => {
    const { fetchFn, push } = fedStream();
    const generator = createGenerator(openRouter, { fetch: fetchFn, timeoutMs: 100 });
    const result = streamText({ model: generator.model, maxRetries: 0, prompt: 'q' });
    const deltas: string[] = [];
    const errors: unknown[] = [];
    const reading = (async () => {
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') deltas.push(part.text);
        if (part.type === 'error') errors.push(part.error);
      }
    })();

    await vi.advanceTimersByTimeAsync(0);
    push(chunk({ role: 'assistant', content: '' }, null));
    push(chunk({ content: 'The exam ' }, null));
    await vi.advanceTimersByTimeAsync(60);
    push(chunk({ content: 'period ' }, null));
    await vi.advanceTimersByTimeAsync(60);
    // 120 ms into the stream, with no gap longer than the timeout
    expect(deltas.join('')).toBe('The exam period ');
    expect(errors).toHaveLength(0);

    // Nothing more arrives
    await vi.advanceTimersByTimeAsync(100);
    await reading;
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(ModelRequestTimeoutError);
    expect((errors[0] as Error).message).toMatch(/timed out after 100 ms waiting for the next chunk/);
    expect((errors[0] as Error).name).toBe('TimeoutError');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the abort of the caller, which the chat request passes, as it is: no retry, no timeout error', async () => {
    const { fetchFn, calls } = hangingFetch();
    const generator = createGenerator(openRouter, { fetch: fetchFn, timeoutMs: 100 });
    const caller = new AbortController();
    const outcome = generateText({ model: generator.model, maxRetries: 2, prompt: 'q', abortSignal: caller.signal }).then(
      () => null,
      (error: unknown) => error as Error
    );
    await vi.advanceTimersByTimeAsync(10);
    caller.abort();
    const error = await outcome;
    expect(error?.name).toBe('AbortError');
    expect(error).not.toBeInstanceOf(ModelRequestTimeoutError);
    expect(calls()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves an answer that arrives in time alone', async () => {
    const { requests, fetchFn } = fakeEndpoint(() => completion('ok'));
    const generator = createGenerator(local, { fetch: fetchFn, timeoutMs: 100 });
    expect((await generateText({ model: generator.model, ...GENERATION_SETTINGS, prompt: 'q' })).text).toBe('ok');
    expect(requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
