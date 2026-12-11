import { generateText } from 'ai';
import { GENERATION_SETTINGS, type Generator } from './generation.ts';

// One non-streamed completion of the configured generator (architecture.md, Sections 3.5 and 7.7),
// for the worker's short texts such as the source guide: the same pinned model and provider and the
// same routing policy as the chat, greedy decoding, minimal reasoning, and the token counts and the
// endpoint the provider reports, so the caller can price the request and record what served it.

export interface CompletionRequest {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  abortSignal?: AbortSignal;
}

export interface Completion {
  text: string;
  inputTokens: number;
  outputTokens: number;
  // The upstream endpoint that served the request, when the response names it (OpenRouter does)
  servedBy?: string | null;
}

export const MINIMAL_REASONING_OPTIONS = { openrouter: { reasoning: { effort: 'minimal' } } } as const;

export async function completeText(generator: Generator, request: CompletionRequest): Promise<Completion> {
  const result = await generateText({
    model: generator.model,
    system: request.system,
    prompt: request.prompt,
    ...GENERATION_SETTINGS,
    maxOutputTokens: request.maxOutputTokens,
    providerOptions: MINIMAL_REASONING_OPTIONS,
    maxRetries: 2,
    ...(request.abortSignal && { abortSignal: request.abortSignal })
  });
  const named = result.providerMetadata?.openrouter?.provider;
  return { text: result.text, inputTokens: result.usage.inputTokens ?? 0, outputTokens: result.usage.outputTokens ?? 0, servedBy: typeof named === 'string' && named ? named : null };
}
