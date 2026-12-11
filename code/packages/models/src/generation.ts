import { wrapLanguageModel, type LanguageModel } from 'ai';
import type { GeneratorConfig } from '@rag/shared';
import { createOpenAICompatibleClient } from './openai-compatible.ts';
import { createOpenRouterClient, routedChatModel } from './openrouter.ts';

// The provider layer of generation (architecture.md, Sections 3.5, 7.1 and 7.7). The generator is
// built from configuration: on OpenRouter it is pinned to one upstream provider with fallbacks off
// and carries the routing policy, so a model without a compliant endpoint fails at its first request;
// on a local OpenAI-compatible server (Ollama, llama.cpp, vLLM) the same request goes out without
// the routing fields and nothing leaves the machine. Swapping one for the other changes only the
// variables of the configuration.
//
// Every request of the generator is bounded by a timeout (timeout.ts; `timeoutMs` of
// createGenerator, 120 s by default). An answer streams, so the timeout is not a total: it bounds
// the wait for the response headers and then the gap between two chunks of the stream (an idle
// timeout; OpenRouter's keepalive comments count as chunks), so a long answer that keeps arriving is
// never cut. The AI SDK 7 call (streamText, ToolLoopAgent.stream) offers the same two bounds as
// `timeout: { firstChunkMs, chunkMs }`, but that aborts with a TimeoutError, which the retry policy
// rethrows unretried, and it would have to travel with every call; the transport timer applies to
// every call made with the model, under the retry policy of that call (a timed-out wait for the
// headers is one failed attempt within maxRetries; a stall inside the stream ends the stream with
// the error, as any stream error does), and it composes with the abort signal the call passes, so
// the chat request's own abort keeps cancelling the request with its own error.

// Greedy decoding with a fixed seed (Section 7.1). This does not make a hosted model deterministic;
// what is claimed is that the settings are fixed and the model and provider are pinned.
export const GENERATION_SETTINGS = { temperature: 0, seed: 0 } as const;

export interface GeneratorDescription {
  backend: GeneratorConfig['backend'];
  model: string;
  // The configured upstream endpoints on OpenRouter (one, or several in order); "local" for a
  // local server. The endpoint that served an answer is read from the response (pipeline.ts).
  provider: string;
}

export interface Generator {
  model: LanguageModel;
  description: GeneratorDescription;
}

export function describeGenerator(config: GeneratorConfig): GeneratorDescription {
  return config.backend === 'openrouter'
    ? { backend: config.backend, model: config.model, provider: config.provider }
    : { backend: config.backend, model: config.model, provider: 'local' };
}

export const DEFAULT_GENERATION_TIMEOUT_MS = 120_000;

export interface GeneratorOptions {
  // Injected in tests; defaults to the global fetch
  fetch?: typeof fetch;
  // Per-request timeout in milliseconds, as described above
  timeoutMs?: number;
}

export function createGenerator(config: GeneratorConfig, options: GeneratorOptions = {}): Generator {
  const { fetch: fetchFn, timeoutMs = DEFAULT_GENERATION_TIMEOUT_MS } = options;
  if (config.backend === 'openai-compatible') {
    const client = createOpenAICompatibleClient({ baseURL: config.baseURL, apiKey: config.apiKey, timeoutMs, ...(fetchFn && { fetch: fetchFn }) });
    return { model: client.chatModel(config.model), description: describeGenerator(config) };
  }
  const client = createOpenRouterClient({ apiKey: config.apiKey, baseURL: config.baseURL, timeoutMs, ...(fetchFn && { fetch: fetchFn }) });
  return { model: routedChatModel(client, { model: config.model, provider: config.provider }), description: describeGenerator(config) };
}

// Raised before a request leaves the server when its payload holds a secret of the linked student
export class PayloadRefusedError extends Error {
  constructor() {
    super('the model request holds a credential of the linked Neptun account and was not sent');
    this.name = 'PayloadRefusedError';
  }
}

export interface PayloadSecrets {
  // The bearer token (and any session cookie) of the Neptun link: refused wherever it appears
  tokens: readonly string[];
  // The Neptun code of the linked student: refused as a whole word, in any letter case
  identifiers: readonly string[];
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// True when the text holds one of the secrets
export function containsSecret(text: string, secrets: PayloadSecrets): boolean {
  if (secrets.tokens.some(token => token.length > 0 && text.includes(token))) return true;
  return secrets.identifiers.some(code => code.length > 0 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(code)}(?![\\p{L}\\p{N}])`, 'iu').test(text));
}

// The model adapter's refusal (Sections 7.7 and 9): every request of the wrapped model is checked,
// its messages and tool definitions together, before it is sent. The secrets are read per request,
// so a renewed token is covered from the moment it exists.
export function guardLanguageModel(model: LanguageModel, secrets: () => PayloadSecrets): LanguageModel {
  if (typeof model === 'string') throw new Error('the payload guard needs a model instance, not a model id');
  return wrapLanguageModel({
    model,
    middleware: {
      transformParams: async ({ params }) => {
        if (containsSecret(JSON.stringify({ prompt: params.prompt, tools: params.tools ?? [] }), secrets())) throw new PayloadRefusedError();
        return params;
      }
    }
  });
}
