import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { AssembledContext, ContextBlock, RetrievalTrace } from '@rag/retrieval';

// Fakes for the generation tests: a scripted language model, a context and a retrieval trace. No
// test calls a real model.

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };

export type Reply = { text: string[] } | { toolCall: { name: string; input: object } } | { error: string };

export interface ModelCall {
  system: string;
  // The prompt of the call as JSON, tool messages included
  prompt: string;
  toolNames: string[];
  toolChoice: unknown;
  temperature: unknown;
  providerOptions: unknown;
}

// A model whose every step is decided by `script` from the call it receives; `servedBy` names the
// endpoint the finish part reports, as OpenRouter's provider does
export function scriptedModel(script: (call: ModelCall, step: number) => Reply, options: { servedBy?: string } = {}) {
  const calls: ModelCall[] = [];
  const finishMetadata = options.servedBy ? { providerMetadata: { openrouter: { provider: options.servedBy } } } : {};
  const model = new MockLanguageModelV4({
    provider: 'fake',
    modelId: 'fake-generator',
    doStream: async (options: any) => {
      const system = options.prompt.filter((m: any) => m.role === 'system').map((m: any) => m.content).join('\n');
      const call: ModelCall = {
        system,
        prompt: JSON.stringify(options.prompt),
        toolNames: (options.tools ?? []).map((t: any) => t.name),
        toolChoice: options.toolChoice,
        temperature: options.temperature,
        providerOptions: options.providerOptions
      };
      calls.push(call);
      const reply = script(call, calls.length);
      if ('error' in reply) throw new Error(reply.error);
      const chunks: any[] = [{ type: 'stream-start', warnings: [] }];
      if ('toolCall' in reply) {
        chunks.push({ type: 'tool-call', toolCallId: `call-${calls.length}`, toolName: reply.toolCall.name, input: JSON.stringify(reply.toolCall.input) });
        chunks.push({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage });
      } else {
        chunks.push({ type: 'text-start', id: 't' });
        for (const delta of reply.text) chunks.push({ type: 'text-delta', id: 't', delta });
        chunks.push({ type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage, ...finishMetadata });
      }
      return { stream: simulateReadableStream({ chunks }) };
    }
  });
  return { model, calls };
}

// A model for non-streamed calls (generateText, as the synopsis and the translation make): it records
// each prompt and answers `text`, after `gate` resolves when one is given
export function generatingModel(text: string, options: { gate?: Promise<void> } = {}) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    provider: 'fake',
    modelId: 'fake-generator',
    doGenerate: async (call: any) => {
      prompts.push(JSON.stringify(call.prompt));
      if (options.gate) await options.gate;
      return { content: [{ type: 'text', text }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] } as any;
    }
  });
  return { model, prompts };
}

export function block(citation: number, overrides: Partial<ContextBlock> = {}): ContextBlock {
  return {
    citation,
    rank: citation,
    chunkId: `chunk-${citation}`,
    documentId: `doc-${citation}`,
    documentVersionId: `ver-${citation}`,
    title: `Document ${citation}`,
    url: `https://uni-obuda.hu/doc-${citation}.pdf`,
    language: 'hu',
    headingPath: ['II. fejezet', '45. §'],
    sectionNumber: '45',
    page: 12,
    validFrom: '2026-09-01',
    validTo: null,
    text: `Body of block ${citation}.`,
    tokenCount: 100,
    bodyStart: 0,
    bodyEnd: 100,
    translationGroup: null,
    ...overrides
  };
}

export function contextOf(blocks: ContextBlock[]): AssembledContext {
  return { blocks, rankedChunkIds: blocks.map(b => b.chunkId), usedTokens: blocks.length * 100, budget: 3000, dropped: [] };
}

export function trace(overrides: Partial<RetrievalTrace> = {}): RetrievalTrace {
  return {
    method: 'hybrid',
    rrfK: 10,
    candidates: 30,
    filters: {},
    bm25: [],
    dense: [],
    densePerLanguage: {},
    bestSimilarity: 0.9,
    reranked: false,
    rerankServedBy: null,
    bestRerankScore: null,
    timings: { bm25Ms: 1, denseMs: 1, rerankMs: 0, totalMs: 2 },
    ...overrides
  };
}
