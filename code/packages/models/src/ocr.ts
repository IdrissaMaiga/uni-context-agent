import { generateText, type LanguageModel } from 'ai';
import type { ModelRef, OcrConfig } from '@rag/shared';
import { createOpenAICompatibleClient } from './openai-compatible.ts';
import { createOpenRouterClient, routedChatModel, type OpenRouterClient } from './openrouter.ts';

// Transcribes a rendered page image. Used only for PDF pages without a text layer;
// every other format is parsed without a model. Every request is bounded by a timeout
// (timeout.ts; `timeoutMs` of createOcrFromConfig, 120 s by default, since a dense page takes a
// vision model tens of seconds): a request that is not answered in time fails as one attempt of the
// retry policy. createOcrAdapter and createOpenRouterOcr take a model or a client the caller built,
// so there the timeout is the client's (`timeoutMs` of createOpenRouterClient).
export interface OcrAdapter {
  transcribePage(image: Uint8Array, context: { pageNumber: number }): Promise<string>;
}

export interface OcrOptions {
  // Output cap per page. Without one, OpenRouter reserves the model's whole output window
  // against the key's credit limit. A dense A4 page is about 1,500 tokens.
  maxOutputTokens?: number;
  // Retries with exponential backoff (2 s, 4 s, 8 s, ...). The provider is pinned without fallback
  // (Section 7.7), so a short upstream rate limit is waited out instead of failing the document.
  maxRetries?: number;
}

const DEFAULT_MAX_OUTPUT_TOKENS = 4096;
const DEFAULT_MAX_RETRIES = 5;
export const DEFAULT_OCR_TIMEOUT_MS = 120_000;

// The answer is Markdown so the parser can recover headings, list items and table rows
export const OCR_PROMPT = [
  'Transcribe all text on this page exactly as written, in reading order. Do not translate, summarise or correct it.',
  'Copy every word verbatim: never replace a word with a synonym, never rephrase, never complete or fix a sentence.',
  'Format the output as Markdown: "#", "##", "###" for headings by visual level, "- " for list items,',
  'and "| a | b |" rows for tables, with the header row first followed by a "| --- | --- |" separator row.',
  'Leave out page numbers and running headers or footers. Output only the transcription.',
  'If the page contains no text, output nothing.'
].join(' ');

export function createOcrAdapter(model: LanguageModel, options: OcrOptions = {}): OcrAdapter {
  const maxOutputTokens = options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  return {
    async transcribePage(image) {
      const result = await generateText({
        model,
        temperature: 0,
        maxOutputTokens,
        maxRetries,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: OCR_PROMPT },
              { type: 'file', data: image, mediaType: 'image/png' }
            ]
          }
        ]
      });
      if (result.finishReason === 'length') {
        throw new Error(`OCR output reached the ${maxOutputTokens}-token cap; the page transcription would be cut off`);
      }
      return unwrapCodeFence(result.text);
    }
  };
}

// Some models wrap their answer in a code fence ("```markdown ... ```"), or answer an empty page
// with an empty one ("```json {} ```"); the transcription is what is inside, and {} or [] is nothing
export function unwrapCodeFence(text: string): string {
  const fenced = /^\s*```[\w-]*\s*\n?([\s\S]*?)\n?\s*```\s*$/.exec(text);
  const inner = (fenced ? fenced[1]! : text).trim();
  return /^(\{\s*\}|\[\s*\])$/.test(inner) ? '' : inner;
}

export function createOpenRouterOcr(client: OpenRouterClient, ref: ModelRef, options: OcrOptions = {}): OcrAdapter {
  return createOcrAdapter(routedChatModel(client, ref), options);
}

// Builds the OCR adapter from configuration: OpenRouter with the routing policy and a pinned
// provider, or a local OpenAI-compatible server. Swapping one for the other is a configuration change.
export function createOcrFromConfig(config: OcrConfig, options: OcrOptions & { fetch?: typeof fetch; timeoutMs?: number } = {}): OcrAdapter {
  const { fetch: fetchFn, timeoutMs = DEFAULT_OCR_TIMEOUT_MS, ...ocrOptions } = options;
  if (config.backend === 'openai-compatible') {
    const client = createOpenAICompatibleClient({ baseURL: config.baseURL, apiKey: config.apiKey, timeoutMs, ...(fetchFn && { fetch: fetchFn }) });
    return createOcrAdapter(client.chatModel(config.model), ocrOptions);
  }
  const client = createOpenRouterClient({ apiKey: config.apiKey, baseURL: config.baseURL, timeoutMs, ...(fetchFn && { fetch: fetchFn }) });
  return createOpenRouterOcr(client, { model: config.model, provider: config.provider }, ocrOptions);
}
