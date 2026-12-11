import { mkdtempSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backendOfEndpoint,
  createEmbedderFromSettings,
  createMemoryVectorCache,
  decodeVector,
  encodeVector,
  openFileVectorCache,
  prefixFor,
  vectorCacheKey,
  type EmbeddingSettings
} from './index.ts';

// The three embedding configurations of Section 5.5, as the seed holds them
const E5: EmbeddingSettings = {
  name: 'e5_large',
  model: 'intfloat/multilingual-e5-large',
  endpoint: 'https://openrouter.ai/api/v1',
  provider: 'DeepInfra',
  dimensions: 4,
  passagePrefix: 'passage: ',
  queryPrefix: 'query: ',
  maxInputTokens: 512
};
const BGE: EmbeddingSettings = { ...E5, name: 'bge_m3', model: 'BAAI/bge-m3', provider: 'Parasail', passagePrefix: '', queryPrefix: '', maxInputTokens: 8192 };
const QWEN_PREFIX = 'Instruct: Given a question, retrieve the passages that answer it\nQuery: ';
const QWEN: EmbeddingSettings = { ...E5, name: 'qwen3_4b', model: 'Qwen/Qwen3-Embedding-4B', passagePrefix: '', queryPrefix: QWEN_PREFIX, maxInputTokens: 32768 };

// A fake embeddings endpoint: the vector of a text is derived from its length, so tests can
// predict it, and every request is recorded
function fakeEmbeddings(options: { dimensions?: number; failures?: number[]; provider?: string } = {}) {
  const requests: Array<{ url: string; headers: Headers; body: any }> = [];
  const failures = [...(options.failures ?? [])];
  const fetchFn: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body));
    requests.push({ url: String(input), headers: new Headers(init?.headers), body });
    const status = failures.shift();
    if (status) return new Response(JSON.stringify({ error: { code: status, message: 'upstream busy' } }), { status, headers: { 'content-type': 'application/json' } });
    const dims = options.dimensions ?? 4;
    return new Response(
      JSON.stringify({
        object: 'list',
        model: body.model,
        provider: options.provider ?? 'DeepInfra',
        data: (body.input as string[]).map((text, index) => ({ object: 'embedding', index, embedding: Array.from({ length: dims }, (_, d) => (text.length + d) / 100) })),
        usage: { prompt_tokens: 7 * body.input.length, total_tokens: 7 * body.input.length }
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
  return { requests, fetchFn };
}

const vectorOf = (text: string) => [0, 1, 2, 3].map(d => (text.length + d) / 100);

// A fetch that never answers; it rejects with the abort reason when its signal fires, as undici does
function hangingFetch() {
  let calls = 0;
  const fetchFn: typeof fetch = (_input, init) => {
    calls += 1;
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
  };
  return { fetchFn, calls: () => calls };
}

describe('embedding adapter', () => {
  it('sends passages with the passage prefix, the routing policy and the pinned provider', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    const embedder = createEmbedderFromSettings(E5, { apiKey: 'sk-or-test', fetch: fetchFn });

    const result = await embedder.embed(['A vizsgaidőszak', 'Exam period'], 'passage');

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request!.url).toBe('https://openrouter.ai/api/v1/embeddings');
    expect(request!.headers.get('authorization')).toBe('Bearer sk-or-test');
    expect(request!.body.model).toBe('intfloat/multilingual-e5-large');
    expect(request!.body.input).toEqual(['passage: A vizsgaidőszak', 'passage: Exam period']);
    expect(request!.body.provider).toEqual({ data_collection: 'deny', zdr: true, order: ['DeepInfra'], allow_fallbacks: false });
    expect(result.vectors).toEqual([vectorOf('passage: A vizsgaidőszak'), vectorOf('passage: Exam period')]);
    expect(result).toMatchObject({ cached: 0, embedded: 2, servedBy: ['DeepInfra'], tokens: 14, truncated: [] });
  });

  it('applies the query prefix of each model: e5 "query: ", BGE-M3 none, Qwen3 the task instruction', async () => {
    for (const [settings, expected] of [
      [E5, 'query: Mikor kezdődik a vizsgaidőszak?'],
      [BGE, 'Mikor kezdődik a vizsgaidőszak?'],
      [QWEN, `${QWEN_PREFIX}Mikor kezdődik a vizsgaidőszak?`]
    ] as const) {
      const { requests, fetchFn } = fakeEmbeddings();
      const embedder = createEmbedderFromSettings(settings, { apiKey: 'k', fetch: fetchFn });
      expect(await embedder.embedQuery('Mikor kezdődik a vizsgaidőszak?')).toEqual(vectorOf(expected));
      expect(requests[0]!.body.input).toEqual([expected]);
    }
    expect([prefixFor(QWEN, 'passage'), prefixFor(BGE, 'passage'), prefixFor(E5, 'passage')]).toEqual(['', '', 'passage: ']);
  });

  it('embeds in batches, one request after another', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    const embedder = createEmbedderFromSettings(BGE, { apiKey: 'k', fetch: fetchFn, batchSize: 2 });
    const texts = ['a', 'bb', 'ccc', 'dddd', 'eeeee'];
    const result = await embedder.embed(texts, 'passage');
    expect(requests.map(r => r.body.input)).toEqual([['a', 'bb'], ['ccc', 'dddd'], ['eeeee']]);
    expect(result.vectors).toEqual(texts.map(vectorOf));
  });

  it('retries a rate-limited request and then succeeds', async () => {
    const { requests, fetchFn } = fakeEmbeddings({ failures: [429] });
    const embedder = createEmbedderFromSettings(BGE, { apiKey: 'k', fetch: fetchFn, maxRetries: 2 });
    const started = Date.now();
    expect((await embedder.embed(['x'], 'passage')).vectors).toEqual([vectorOf('x')]);
    expect(requests).toHaveLength(2);
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 15_000);

  it('fails visibly when no endpoint meets the routing policy', async () => {
    const { fetchFn } = fakeEmbeddings({ failures: [404] });
    const embedder = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn, maxRetries: 0 });
    await expect(embedder.embed(['x'], 'passage')).rejects.toThrow();
  });

  it('refuses vectors whose dimensions differ from the configuration', async () => {
    const { fetchFn } = fakeEmbeddings({ dimensions: 3 });
    const embedder = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn });
    await expect(embedder.embed(['x'], 'passage')).rejects.toThrow(/3 dimensions.*expects 4/);
  });

  it('reports inputs that exceed the model input limit, counted with the given tokeniser', async () => {
    const { fetchFn } = fakeEmbeddings();
    const embedder = createEmbedderFromSettings({ ...E5, maxInputTokens: 3 }, { apiKey: 'k', fetch: fetchFn, countTokens: text => text.split(' ').length });
    const result = await embedder.embed(['one two', 'one two three'], 'passage');
    // "passage: one two" is 3 words, "passage: one two three" is 4
    expect(result.truncated).toEqual([1]);
  });

  it('runs on a local OpenAI-compatible server without the routing fields', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    const embedder = createEmbedderFromSettings({ ...E5, endpoint: 'http://localhost:11434/v1' }, { fetch: fetchFn });
    await embedder.embed(['x'], 'passage');
    expect(requests[0]!.url).toBe('http://localhost:11434/v1/embeddings');
    expect(requests[0]!.headers.get('authorization')).toBeNull();
    expect(requests[0]!.body.provider).toBeUndefined();
    expect(requests[0]!.body.input).toEqual(['passage: x']);
  });

  it('truncates a query that exceeds the conservative character limit of maxInputTokens', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    // maxInputTokens 10 => limit is 10 * 3 = 30 chars minus the 7-char prefix "query: " = 23 chars available
    const embedder = createEmbedderFromSettings({ ...E5, maxInputTokens: 10 }, { apiKey: 'k', fetch: fetchFn });
    const longQuery = 'a'.repeat(50);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await embedder.embedQuery(longQuery);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toMatch(/truncated from 50 to 23/);
    // The request receives the truncated text with the query prefix
    expect(requests[0]!.body.input).toEqual(['query: ' + 'a'.repeat(23)]);
    warn.mockRestore();
  });

  it('does not truncate a query that fits within the character limit', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    const embedder = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // E5 has maxInputTokens 512 => 512 * 3 = 1536 chars minus 7-char prefix = 1529
    await embedder.embedQuery('Mikor kezdődik a vizsgaidőszak?');
    expect(warn).not.toHaveBeenCalled();
    expect(requests[0]!.body.input).toEqual(['query: Mikor kezdődik a vizsgaidőszak?']);
    warn.mockRestore();
  });

  it('needs an API key for OpenRouter and tells the two backends apart by endpoint', () => {
    expect(() => createEmbedderFromSettings(E5)).toThrow(/OPENROUTER_API_KEY/);
    expect(backendOfEndpoint('https://openrouter.ai/api/v1')).toBe('openrouter');
    expect(backendOfEndpoint('http://localhost:8080/v1')).toBe('openai-compatible');
  });
});

describe('vector cache', () => {
  it('never embeds a text twice under the same configuration', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    const cache = createMemoryVectorCache();
    const embedder = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn, cache });

    await embedder.embed(['a', 'b'], 'passage');
    const second = await embedder.embed(['b', 'c', 'a'], 'passage');

    expect(requests.map(r => r.body.input)).toEqual([['passage: a', 'passage: b'], ['passage: c']]);
    expect(second).toMatchObject({ cached: 2, embedded: 1 });
    expect(second.vectors).toEqual([vectorOf('passage: b'), vectorOf('passage: c'), vectorOf('passage: a')]);
    expect(cache.size).toBe(3);
  });

  it('keys by endpoint, provider, model, revision, dimensions, prefix and text', () => {
    const base = vectorCacheKey(E5, 'passage: ', 'text');
    expect(vectorCacheKey(E5, 'passage: ', 'text')).toBe(base);
    for (const other of [
      vectorCacheKey(E5, 'query: ', 'text'),
      vectorCacheKey(E5, 'passage: ', 'text '),
      vectorCacheKey({ ...E5, model: 'BAAI/bge-m3' }, 'passage: ', 'text'),
      vectorCacheKey({ ...E5, provider: 'Parasail' }, 'passage: ', 'text'),
      vectorCacheKey({ ...E5, endpoint: 'http://localhost:11434/v1' }, 'passage: ', 'text'),
      vectorCacheKey({ ...E5, revision: 'sha256:abc' }, 'passage: ', 'text'),
      vectorCacheKey({ ...E5, dimensions: 1024 }, 'passage: ', 'text')
    ]) {
      expect(other).not.toBe(base);
    }
  });

  it('keeps vectors in an append-only file that a new process reads back, after a crash too', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'vectors-')), 'e5_large.jsonl');
    const { requests, fetchFn } = fakeEmbeddings();
    const first = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn, cache: openFileVectorCache(file) });
    await first.embed(['a', 'b'], 'passage');

    // A crash in the middle of a write leaves an incomplete last line
    appendFileSync(file, '{"k":"cut off');
    const reopened = openFileVectorCache(file);
    expect(reopened.size).toBe(2);
    const second = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn, cache: reopened });
    const result = await second.embed(['a', 'b', 'c'], 'passage');
    expect(result).toMatchObject({ cached: 2, embedded: 1 });
    expect(requests).toHaveLength(2);
    expect(openFileVectorCache(file).size).toBe(3);
    expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(4);
  });

  it('stores float32 vectors losslessly at the precision of pgvector', () => {
    const vector = [0.1, -0.25, 1e-7, 3];
    expect(decodeVector(encodeVector(vector))).toEqual(Array.from(new Float32Array(vector)));
    const file = join(mkdtempSync(join(tmpdir(), 'vectors-')), 'v.jsonl');
    writeFileSync(file, '');
    expect(openFileVectorCache(file).size).toBe(0);
  });
});

describe('embedding adapter timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('aborts a request that is never answered and counts the attempt against the retry budget', async () => {
    const { fetchFn, calls } = hangingFetch();
    const embedder = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn, timeoutMs: 100, maxRetries: 1 });
    const outcome = embedder.embed(['x'], 'passage').then(
      () => null,
      (error: unknown) => error as Error
    );

    // The first attempt times out, the policy waits its backoff and sends the second, which times out too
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

  it('leaves a request answered in time alone', async () => {
    const { requests, fetchFn } = fakeEmbeddings();
    const embedder = createEmbedderFromSettings(E5, { apiKey: 'k', fetch: fetchFn, timeoutMs: 100 });
    expect((await embedder.embed(['x'], 'passage')).vectors).toEqual([vectorOf('passage: x')]);
    expect(requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
