import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRerankAdapter, ModelRequestTimeoutError, type RerankerSettings } from './index.ts';

const QWEN_RERANKER: RerankerSettings = {
  name: 'qwen3_reranker_8b',
  model: 'Qwen/Qwen3-Reranker-8B',
  endpoint: 'https://openrouter.ai/api/v1',
  provider: 'Fireworks'
};

function fakeRerank(replies: Array<{ status?: number; body: unknown }>) {
  const requests: Array<{ url: string; headers: Headers; body: any }> = [];
  const fetchFn: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    const reply = replies.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { requests, fetchFn };
}

const noSleep = async () => {};

// A fetch that never answers; it rejects with the abort reason when its signal fires, as undici does
function hangingFetch() {
  let calls = 0;
  const fetchFn: typeof fetch = (_input, init) => {
    calls += 1;
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
  };
  return { fetchFn, calls: () => calls };
}

describe('rerank adapter', () => {
  it('sends the query and documents with the routing policy and returns scores in document order', async () => {
    const { requests, fetchFn } = fakeRerank([
      { body: { id: 'gen-1', provider: 'Fireworks', results: [{ index: 1, relevance_score: 0.9 }, { index: 0, relevance_score: 0.2 }, { index: 2, relevance_score: 0.5 }] } }
    ]);
    const reranker = createRerankAdapter(QWEN_RERANKER, { apiKey: 'sk-or-test', fetch: fetchFn });

    const result = await reranker.rerank('vizsga', ['a', 'b', 'c']);

    expect(result).toEqual({ scores: [0.2, 0.9, 0.5], servedBy: 'Fireworks' });
    const [request] = requests;
    expect(request!.url).toBe('https://openrouter.ai/api/v1/rerank');
    expect(request!.headers.get('authorization')).toBe('Bearer sk-or-test');
    expect(request!.body).toEqual({
      model: 'Qwen/Qwen3-Reranker-8B',
      query: 'vizsga',
      documents: ['a', 'b', 'c'],
      top_n: 3,
      provider: { data_collection: 'deny', zdr: true, order: ['Fireworks'], allow_fallbacks: false }
    });
  });

  it('retries a rate limit with exponential backoff, but not a refused policy', async () => {
    const delays: number[] = [];
    const { requests, fetchFn } = fakeRerank([{ status: 429, body: {} }, { status: 503, body: {} }, { body: { results: [{ index: 0, relevance_score: 1 }] } }]);
    const reranker = createRerankAdapter(QWEN_RERANKER, { apiKey: 'k', fetch: fetchFn, sleep: async ms => void delays.push(ms) });
    expect((await reranker.rerank('q', ['a'])).scores).toEqual([1]);
    expect(requests).toHaveLength(3);
    expect(delays).toEqual([2000, 4000]);

    const refused = fakeRerank([{ status: 404, body: { error: { message: 'No endpoints found matching your data policy' } } }]);
    const strict = createRerankAdapter(QWEN_RERANKER, { apiKey: 'k', fetch: refused.fetchFn, sleep: noSleep });
    await expect(strict.rerank('q', ['a'])).rejects.toThrow(/HTTP 404.*data policy/);
    expect(refused.requests).toHaveLength(1);
  });

  it('refuses an answer that leaves a document without a score', async () => {
    const { fetchFn } = fakeRerank([{ body: { results: [{ index: 0, relevance_score: 0.3 }] } }]);
    const reranker = createRerankAdapter(QWEN_RERANKER, { apiKey: 'k', fetch: fetchFn });
    await expect(reranker.rerank('q', ['a', 'b'])).rejects.toThrow(/fewer than the 2/);
  });

  it('runs on a local server with a compatible endpoint, without the routing fields', async () => {
    const { requests, fetchFn } = fakeRerank([{ body: { results: [{ index: 0, relevance_score: 0.7 }] } }]);
    const reranker = createRerankAdapter({ ...QWEN_RERANKER, endpoint: 'http://localhost:8080/v1/' }, { fetch: fetchFn });
    expect(await reranker.rerank('q', ['a'])).toEqual({ scores: [0.7], servedBy: null });
    expect(requests[0]!.url).toBe('http://localhost:8080/v1/rerank');
    expect(requests[0]!.body.provider).toBeUndefined();
    expect(requests[0]!.headers.get('authorization')).toBeNull();
  });

  it('sends nothing for an empty list and needs a key for OpenRouter', async () => {
    const { requests, fetchFn } = fakeRerank([]);
    expect(await createRerankAdapter(QWEN_RERANKER, { apiKey: 'k', fetch: fetchFn }).rerank('q', [])).toEqual({ scores: [], servedBy: null });
    expect(requests).toHaveLength(0);
    expect(() => createRerankAdapter(QWEN_RERANKER)).toThrow(/OPENROUTER_API_KEY/);
  });
});

describe('rerank adapter timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('aborts a request that is never answered and retries it within the budget', async () => {
    const delays: number[] = [];
    const { fetchFn, calls } = hangingFetch();
    const reranker = createRerankAdapter(QWEN_RERANKER, { apiKey: 'k', fetch: fetchFn, timeoutMs: 100, maxRetries: 1, sleep: async ms => void delays.push(ms) });
    const outcome = reranker.rerank('q', ['a']).then(
      () => null,
      (error: unknown) => error as Error
    );

    await vi.advanceTimersByTimeAsync(100);
    expect(calls()).toBe(2);
    expect(delays).toEqual([2000]);
    await vi.advanceTimersByTimeAsync(100);

    const error = await outcome;
    expect(error).toBeInstanceOf(ModelRequestTimeoutError);
    expect(error?.message).toMatch(/timed out after 100 ms waiting for the response/);
    expect(calls()).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves a request answered in time alone', async () => {
    const { requests, fetchFn } = fakeRerank([{ body: { results: [{ index: 0, relevance_score: 0.4 }] } }]);
    const reranker = createRerankAdapter(QWEN_RERANKER, { apiKey: 'k', fetch: fetchFn, timeoutMs: 100, sleep: noSleep });
    expect((await reranker.rerank('q', ['a'])).scores).toEqual([0.4]);
    expect(requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
