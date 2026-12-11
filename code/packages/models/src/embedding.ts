import { embedMany, type EmbeddingModel } from 'ai';
import { OPENROUTER_URL } from '@rag/shared';
import { createOpenAICompatibleClient } from './openai-compatible.ts';
import { createOpenRouterClient, ROUTING_POLICY } from './openrouter.ts';
import type { VectorCache } from './vector-cache.ts';

// The embedding adapter (architecture.md, Sections 4.1 and 5.5). It takes its endpoint, model id
// and pinned upstream provider from the embedding configuration, prepends the passage or query
// prefix of the configuration, embeds in batches with retries, and checks the dimensions of every
// vector. On OpenRouter every request carries the routing policy of Section 7.7 with the provider
// pinned and fallbacks off; a local OpenAI-compatible server receives the same request without them.
// Every request is bounded by a timeout (timeout.ts; `timeoutMs`, 60 s by default): a request that
// is not answered in time fails as one attempt of the retry policy, like a server error.

export interface EmbeddingSettings {
  // Name of the configuration row, e.g. "e5_large"
  name: string;
  model: string;
  // Base URL of an OpenAI-compatible embeddings API
  endpoint: string;
  // Upstream provider the requests are pinned to on OpenRouter; ignored by a local server
  provider: string;
  dimensions: number;
  passagePrefix: string;
  queryPrefix: string;
  maxInputTokens: number;
  // A model revision where the server exposes one (a local model digest); empty on OpenRouter
  revision?: string;
}

export type ModelBackend = 'openrouter' | 'openai-compatible';

// OpenRouter when the endpoint is OpenRouter's API, a local OpenAI-compatible server otherwise
export function backendOfEndpoint(endpoint: string): ModelBackend {
  return new URL(endpoint).hostname === new URL(OPENROUTER_URL).hostname ? 'openrouter' : 'openai-compatible';
}

export type EmbeddingInput = 'passage' | 'query';

export interface EmbedResult {
  vectors: number[][];
  // Inputs whose token count exceeds the model's input limit; the server cuts them (Section 5.4)
  truncated: number[];
  // How many inputs were read from the cache, and how many were sent
  cached: number;
  embedded: number;
  // Upstream providers that served the requests, as the responses report them
  servedBy: string[];
  // Prompt tokens the responses reported
  tokens: number;
}

export interface Embedder {
  readonly settings: EmbeddingSettings;
  embed(texts: readonly string[], input: EmbeddingInput): Promise<EmbedResult>;
  embedQuery(text: string): Promise<number[]>;
}

export interface EmbedderOptions {
  // Texts per request; requests run one after another (plan, section 6: about 10 minutes per build)
  batchSize?: number;
  // Retries with exponential backoff per request, as for OCR
  maxRetries?: number;
  // Counts an input with the model's own tokeniser, a local library; without it no truncation is reported
  countTokens?: (text: string) => number;
  // Content-addressed cache: a text is never embedded twice under the same configuration
  cache?: VectorCache;
}

export const DEFAULT_EMBEDDING_BATCH_SIZE = 32;
const DEFAULT_MAX_RETRIES = 5;

export function prefixFor(settings: EmbeddingSettings, input: EmbeddingInput): string {
  return input === 'query' ? settings.queryPrefix : settings.passagePrefix;
}

export function createEmbedder(model: EmbeddingModel, settings: EmbeddingSettings, options: EmbedderOptions = {}): Embedder {
  const batchSize = options.batchSize ?? DEFAULT_EMBEDDING_BATCH_SIZE;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error(`batch size must be a positive integer, got ${batchSize}`);

  async function embed(texts: readonly string[], input: EmbeddingInput): Promise<EmbedResult> {
    const prefix = prefixFor(settings, input);
    const inputs = texts.map(text => prefix + text);
    const vectors: Array<number[] | undefined> = new Array<number[] | undefined>(texts.length);
    const keys = options.cache ? texts.map(text => options.cache!.keyOf(settings, prefix, text)) : [];

    const missing: number[] = [];
    texts.forEach((_, i) => {
      const hit = options.cache?.get(keys[i]!);
      if (hit) vectors[i] = hit;
      else missing.push(i);
    });

    const truncated = options.countTokens
      ? inputs.flatMap((text, i) => (options.countTokens!(text) > settings.maxInputTokens ? [i] : []))
      : [];

    const servedBy = new Set<string>();
    let tokens = 0;
    for (let start = 0; start < missing.length; start += batchSize) {
      const batch = missing.slice(start, start + batchSize);
      const result = await embedMany({ model, values: batch.map(i => inputs[i]!), maxRetries, maxParallelCalls: 1 });
      if (result.embeddings.length !== batch.length) {
        throw new Error(`${settings.model} returned ${result.embeddings.length} vectors for ${batch.length} inputs`);
      }
      const served = result.providerMetadata?.openrouter?.provider;
      if (typeof served === 'string' && served) servedBy.add(served);
      tokens += result.usage.tokens ?? 0;
      const entries: Array<[string, number[]]> = [];
      result.embeddings.forEach((vector, j) => {
        if (vector.length !== settings.dimensions) {
          throw new Error(`${settings.model} returned ${vector.length} dimensions, the configuration "${settings.name}" expects ${settings.dimensions}`);
        }
        const i = batch[j]!;
        vectors[i] = vector;
        if (options.cache) entries.push([keys[i]!, vector]);
      });
      // Written after every batch, so a build that crashes resumes without paying again
      options.cache?.putMany(entries);
    }

    return {
      vectors: vectors as number[][],
      truncated,
      cached: texts.length - missing.length,
      embedded: missing.length,
      servedBy: [...servedBy],
      tokens
    };
  }

  return {
    settings,
    embed,
    async embedQuery(text) {
      const maxChars = settings.maxInputTokens * 3;
      const prefixChars = settings.queryPrefix.length;
      const available = maxChars - prefixChars;
      let input = text;
      if (available > 0 && text.length > available) {
        input = text.slice(0, available);
        console.warn(`embedQuery: input truncated from ${text.length} to ${available} characters (maxInputTokens ${settings.maxInputTokens})`);
      }
      const { vectors } = await embed([input], 'query');
      return vectors[0]!;
    }
  };
}

export interface EmbedderFromSettingsOptions extends EmbedderOptions {
  // OpenRouter key; required for the OpenRouter backend
  apiKey?: string | undefined;
  // Injected in tests; defaults to the global fetch
  fetch?: typeof fetch;
  // Per-request timeout in milliseconds; a batch of 32 passages takes seconds, and the slowest
  // query embedding of the dry run of 19 October took 23 s
  timeoutMs?: number;
}

export const DEFAULT_EMBEDDING_TIMEOUT_MS = 60_000;

// Builds the embedder from an embedding configuration. Swapping OpenRouter for a local server is a
// change of the endpoint in the configuration, which then needs the equivalence check of Section 5.5.
export function createEmbedderFromSettings(settings: EmbeddingSettings, options: EmbedderFromSettingsOptions = {}): Embedder {
  const { apiKey, fetch: fetchFn, timeoutMs = DEFAULT_EMBEDDING_TIMEOUT_MS, ...embedderOptions } = options;
  if (backendOfEndpoint(settings.endpoint) === 'openai-compatible') {
    const client = createOpenAICompatibleClient({ baseURL: settings.endpoint, apiKey, timeoutMs, ...(fetchFn && { fetch: fetchFn }) });
    return createEmbedder(client.embeddingModel(settings.model), settings, embedderOptions);
  }
  if (!apiKey) throw new Error(`embedding configuration "${settings.name}" uses OpenRouter, which needs OPENROUTER_API_KEY`);
  const client = createOpenRouterClient({ apiKey, baseURL: settings.endpoint, timeoutMs, ...(fetchFn && { fetch: fetchFn }) });
  // zdr is not in the provider package's embedding settings type, but it is sent as given
  const provider = { ...ROUTING_POLICY, order: [settings.provider], allow_fallbacks: false };
  return createEmbedder(client.textEmbeddingModel(settings.model, { provider }), settings, embedderOptions);
}
