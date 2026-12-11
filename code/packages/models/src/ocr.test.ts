import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOcrFromConfig, createOpenRouterClient, createOpenRouterOcr, OCR_PROMPT, ROUTING_POLICY, unwrapCodeFence } from './index.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function fakeOpenRouter(reply: { status?: number; body: unknown }) {
  const requests: Array<{ url: string; headers: Headers; body: any }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { 'content-type': 'application/json' }
    });
  };
  return { requests, fetchFn };
}

const completion = (content: string) => ({
  id: 'gen-1',
  model: 'qwen/qwen2.5-vl-72b-instruct',
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
  usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
});

// A fetch that never answers; it rejects with the abort reason when its signal fires, as undici does
function hangingFetch() {
  let calls = 0;
  const fetchFn: typeof fetch = (_input, init) => {
    calls += 1;
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
  };
  return { fetchFn, calls: () => calls };
}

describe('OpenRouter OCR adapter', () => {
  it('sends the page image with the routing policy, a pinned provider and temperature 0', async () => {
    const { requests, fetchFn } = fakeOpenRouter({ body: completion('  # Notice\n\nText  ') });
    const client = createOpenRouterClient({ apiKey: 'sk-or-test', baseURL: 'https://openrouter.test/api/v1', fetch: fetchFn });
    const ocr = createOpenRouterOcr(client, { model: 'qwen/qwen2.5-vl-72b-instruct', provider: 'deepinfra' });

    const text = await ocr.transcribePage(PNG, { pageNumber: 3 });

    expect(text).toBe('# Notice\n\nText');
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request!.url).toBe('https://openrouter.test/api/v1/chat/completions');
    expect(request!.headers.get('authorization')).toBe('Bearer sk-or-test');
    expect(request!.body.model).toBe('qwen/qwen2.5-vl-72b-instruct');
    expect(request!.body.temperature).toBe(0);
    expect(request!.body.max_tokens).toBe(4096);
    expect(request!.body.provider).toEqual({
      data_collection: 'deny',
      zdr: true,
      order: ['deepinfra'],
      allow_fallbacks: false
    });

    const content = request!.body.messages[0].content;
    expect(content[0]).toEqual({ type: 'text', text: OCR_PROMPT });
    expect(content[1].type).toBe('image_url');
    expect(content[1].image_url.url).toBe(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`);
  });

  it('fails visibly when no endpoint meets the routing policy', async () => {
    const { fetchFn } = fakeOpenRouter({ status: 404, body: { error: { code: 404, message: 'No endpoints found matching your data policy' } } });
    const client = createOpenRouterClient({ apiKey: 'k', baseURL: 'https://openrouter.test/api/v1', fetch: fetchFn });
    const ocr = createOpenRouterOcr(client, { model: 'm', provider: 'p' });
    await expect(ocr.transcribePage(PNG, { pageNumber: 1 })).rejects.toThrow(/data policy/);
  });

  it('refuses a transcription cut off by the output cap instead of storing half a page', async () => {
    const body = completion('partial text');
    body.choices[0]!.finish_reason = 'length';
    const { requests, fetchFn } = fakeOpenRouter({ body });
    const client = createOpenRouterClient({ apiKey: 'k', baseURL: 'https://openrouter.test/api/v1', fetch: fetchFn });
    const ocr = createOpenRouterOcr(client, { model: 'm', provider: 'p' }, { maxOutputTokens: 1000 });
    await expect(ocr.transcribePage(PNG, { pageNumber: 1 })).rejects.toThrow(/1000-token cap/);
    expect(requests[0]!.body.max_tokens).toBe(1000);
  });

  it('runs the same OCR on a local OpenAI-compatible server (Ollama, llama.cpp) from configuration', async () => {
    const { requests, fetchFn } = fakeOpenRouter({ body: completion('Helyi szöveg') });
    const ocr = createOcrFromConfig(
      { backend: 'openai-compatible', baseURL: 'http://localhost:11434/v1', model: 'gemma3:27b' },
      { fetch: fetchFn }
    );

    expect(await ocr.transcribePage(PNG, { pageNumber: 1 })).toBe('Helyi szöveg');
    const [request] = requests;
    expect(request!.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(request!.headers.get('authorization')).toBeNull();
    expect(request!.body.model).toBe('gemma3:27b');
    expect(request!.body.temperature).toBe(0);
    expect(request!.body.max_tokens).toBe(4096);
    expect(request!.body.provider).toBeUndefined();
    expect(request!.body.messages[0].content[1].image_url.url).toBe(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`);
  });

  it('builds the OpenRouter adapter from configuration with the routing policy', async () => {
    const { requests, fetchFn } = fakeOpenRouter({ body: completion('ok') });
    const ocr = createOcrFromConfig(
      { backend: 'openrouter', apiKey: 'sk-or-cfg', baseURL: 'https://openrouter.test/api/v1', model: 'm', provider: 'crusoe/bf16' },
      { fetch: fetchFn }
    );
    await ocr.transcribePage(PNG, { pageNumber: 1 });
    expect(requests[0]!.headers.get('authorization')).toBe('Bearer sk-or-cfg');
    expect(requests[0]!.body.provider).toEqual({ data_collection: 'deny', zdr: true, order: ['crusoe/bf16'], allow_fallbacks: false });
  });

  it('takes the transcription out of a code fence and treats an empty answer as an empty page', () => {
    expect(unwrapCodeFence('```markdown\n# Notice\n\nText\n```')).toBe('# Notice\n\nText');
    expect(unwrapCodeFence('```markdown\n```')).toBe('');
    expect(unwrapCodeFence('```json\n{}\n```')).toBe('');
    expect(unwrapCodeFence('  plain text  ')).toBe('plain text');
    expect(unwrapCodeFence('Text with `code` inside')).toBe('Text with `code` inside');
  });

  it('exposes the routing policy as a constant', () => {
    expect(ROUTING_POLICY).toEqual({ data_collection: 'deny', zdr: true });
  });
});

describe('OCR adapter timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('aborts a transcription that is never answered and counts the attempt against the retry budget', async () => {
    const { fetchFn, calls } = hangingFetch();
    const ocr = createOcrFromConfig(
      { backend: 'openrouter', apiKey: 'k', baseURL: 'https://openrouter.test/api/v1', model: 'm', provider: 'p' },
      { fetch: fetchFn, timeoutMs: 100, maxRetries: 1 }
    );
    const outcome = ocr.transcribePage(PNG, { pageNumber: 1 }).then(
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
  });

  it('leaves a transcription answered in time alone', async () => {
    const { requests, fetchFn } = fakeOpenRouter({ body: completion('Helyi szöveg') });
    const ocr = createOcrFromConfig({ backend: 'openai-compatible', baseURL: 'http://localhost:11434/v1', model: 'gemma3:27b' }, { fetch: fetchFn, timeoutMs: 100 });
    expect(await ocr.transcribePage(PNG, { pageNumber: 1 })).toBe('Helyi szöveg');
    expect(requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
