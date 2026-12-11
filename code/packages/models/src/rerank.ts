import { ROUTING_POLICY } from './openrouter.ts';
import { backendOfEndpoint } from './embedding.ts';
import { globalFetch, ModelRequestTimeoutError, withRequestTimeout } from './timeout.ts';

// The reranking adapter (architecture.md, Sections 4.1 and 6.3): Qwen3-Reranker-8B through
// OpenRouter's rerank endpoint, which the AI SDK provider does not cover, or a local server with a
// compatible endpoint (llama.cpp's /v1/rerank takes the same request). It returns one relevance score
// per document, in the order of the documents given. On OpenRouter the request carries the routing
// policy of Section 7.7 with the provider pinned and fallbacks off. Every request is bounded by a
// timeout (timeout.ts; `timeoutMs`, 60 s by default): a request that is not answered in time counts
// as one failed attempt and is retried with the same backoff as a server error, within maxRetries.

export interface RerankerSettings {
  name: string;
  model: string;
  endpoint: string;
  provider: string;
}

export interface RerankResult {
  scores: number[];
  // The upstream provider that served the request, as the response reports it
  servedBy: string | null;
}

export interface RerankAdapter {
  readonly settings: RerankerSettings;
  // A signal of the caller cancels the request and its retries
  rerank(query: string, documents: readonly string[], options?: { signal?: AbortSignal }): Promise<RerankResult>;
}

export interface RerankAdapterOptions {
  apiKey?: string | undefined;
  // Retries with exponential backoff on a rate limit or a server error
  maxRetries?: number;
  // First backoff delay in milliseconds, doubled per retry (2 s, 4 s, 8 s, ...)
  initialDelayMs?: number;
  // Per-request timeout in milliseconds
  timeoutMs?: number;
  // Injected in tests; default to the global fetch and setTimeout
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_INITIAL_DELAY_MS = 2000;
export const DEFAULT_RERANK_TIMEOUT_MS = 60_000;

interface RerankResponse {
  results?: Array<{ index?: unknown; relevance_score?: unknown }>;
  provider?: unknown;
}

export function createRerankAdapter(settings: RerankerSettings, options: RerankAdapterOptions = {}): RerankAdapter {
  const backend = backendOfEndpoint(settings.endpoint);
  if (backend === 'openrouter' && !options.apiKey) throw new Error(`reranker configuration "${settings.name}" uses OpenRouter, which needs OPENROUTER_API_KEY`);
  const fetchFn = withRequestTimeout(options.fetch ?? globalFetch, options.timeoutMs ?? DEFAULT_RERANK_TIMEOUT_MS);
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const initialDelay = options.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS;
  const url = `${settings.endpoint.replace(/\/+$/u, '')}/rerank`;

  return {
    settings,
    async rerank(query, documents, callOptions = {}) {
      const signal = callOptions.signal;
      if (documents.length === 0) return { scores: [], servedBy: null };
      const body = {
        model: settings.model,
        query,
        documents,
        top_n: documents.length,
        ...(backend === 'openrouter' && { provider: { ...ROUTING_POLICY, order: [settings.provider], allow_fallbacks: false } })
      };
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (options.apiKey) headers.authorization = `Bearer ${options.apiKey}`;

      for (let attempt = 0; ; attempt++) {
        let response: Response;
        signal?.throwIfAborted();
        try {
          response = await fetchFn(url, { method: 'POST', headers, body: JSON.stringify(body), ...(signal && { signal }) });
        } catch (error) {
          // A timed-out attempt is a failed attempt: retried like a server error, within the same budget
          if (!(error instanceof ModelRequestTimeoutError) || attempt >= maxRetries || signal?.aborted) throw error;
          await sleep(initialDelay * 2 ** attempt);
          continue;
        }
        if (response.ok) return parseRerankResponse((await response.json()) as RerankResponse, documents.length, settings.model);
        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable || attempt >= maxRetries) {
          throw new Error(`${settings.model} rerank failed: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
        }
        await sleep(initialDelay * 2 ** attempt);
      }
    }
  };
}

function parseRerankResponse(body: RerankResponse, count: number, model: string): RerankResult {
  const scores: Array<number | undefined> = Array.from({ length: count }, () => undefined);
  for (const result of body.results ?? []) {
    const { index, relevance_score: score } = result;
    if (typeof index !== 'number' || typeof score !== 'number' || index < 0 || index >= count) {
      throw new Error(`${model} returned a malformed rerank result`);
    }
    scores[index] = score;
  }
  if (scores.some(score => score === undefined)) throw new Error(`${model} returned scores for fewer than the ${count} documents sent`);
  return { scores: scores as number[], servedBy: typeof body.provider === 'string' && body.provider ? body.provider : null };
}
