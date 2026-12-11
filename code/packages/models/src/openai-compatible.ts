import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { clientFetch } from './openrouter.ts';

// A local OpenAI-compatible server (Ollama, llama.cpp, vLLM) behind the same adapters as OpenRouter
// (architecture.md, Section 7.1). Requests stay on the machine, so no routing policy applies.

export interface OpenAICompatibleClientOptions {
  baseURL: string;
  apiKey?: string | undefined;
  // Injected in tests; defaults to the global fetch
  fetch?: typeof fetch;
  // Per-request timeout in milliseconds (timeout.ts); the adapters set their defaults
  timeoutMs?: number;
}

export function createOpenAICompatibleClient(options: OpenAICompatibleClientOptions) {
  const fetchFn = clientFetch(options);
  return createOpenAICompatible({
    name: 'local',
    baseURL: options.baseURL,
    ...(options.apiKey && { apiKey: options.apiKey }),
    ...(fetchFn && { fetch: fetchFn })
  });
}

export type OpenAICompatibleClient = ReturnType<typeof createOpenAICompatibleClient>;
