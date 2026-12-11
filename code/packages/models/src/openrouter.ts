import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { ModelRef, OpenRouterConfig } from '@rag/shared';
import { globalFetch, withRequestTimeout } from './timeout.ts';

// Routing policy carried by every request (architecture.md, Section 7.7): only endpoints that
// neither train on nor retain prompts. With no such endpoint the request fails instead of moving on.
export const ROUTING_POLICY = {
  data_collection: 'deny',
  zdr: true
} as const;

export interface OpenRouterClientOptions extends OpenRouterConfig {
  // Injected in tests; defaults to the global fetch
  fetch?: typeof fetch;
  // Per-request timeout in milliseconds (timeout.ts: the wait for the response headers, then the
  // gap between two chunks of the body); the adapters set their defaults, a bare client has none
  timeoutMs?: number;
}

// The fetch of a client: the given or the global one, under the timeout where one is set
export function clientFetch(options: { fetch?: typeof fetch; timeoutMs?: number }): typeof fetch | undefined {
  const fetchFn = options.fetch ?? (options.timeoutMs !== undefined ? globalFetch : undefined);
  return fetchFn && options.timeoutMs !== undefined ? withRequestTimeout(fetchFn, options.timeoutMs) : fetchFn;
}

export function createOpenRouterClient(options: OpenRouterClientOptions) {
  const fetchFn = clientFetch(options);
  return createOpenRouter({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    ...(fetchFn && { fetch: fetchFn })
  });
}

export type OpenRouterClient = ReturnType<typeof createOpenRouterClient>;

// The endpoints of a model reference: one slug, or a comma-separated list tried in that order
export function providerOrder(provider: string): string[] {
  return provider.split(',').map(slug => slug.trim()).filter(Boolean);
}

// A chat model pinned to the named upstream endpoints, tried in order within the routing policy;
// fallbacks stay off, so a request never leaves the named endpoints (a rate-limited first endpoint
// is answered by the second, Wed 21 Oct)
export function routedChatModel(client: OpenRouterClient, ref: ModelRef) {
  return client.chat(ref.model, {
    provider: {
      ...ROUTING_POLICY,
      order: providerOrder(ref.provider),
      allow_fallbacks: false
    }
  });
}
