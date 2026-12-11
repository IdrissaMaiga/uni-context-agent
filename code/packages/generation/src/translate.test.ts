import { describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { Generator } from '@rag/models';
import { MINIMAL_REASONING_OPTIONS, PayloadRefusedError } from '@rag/models';
import { cleanTranslation, createQueryTranslator, createServedQueryTranslator, translationSystemPrompt } from './translate.ts';

// The query translator of the cross-lingual query, with a mock model: no request leaves the machine

function generatorReplying(text: string, seen: any[] = [], servedBy?: string): Generator {
  const model = new MockLanguageModelV4({
    provider: 'fake',
    modelId: 'fake-generator',
    doGenerate: async (options: any) => {
      seen.push(options);
      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } },
        ...(servedBy && { providerMetadata: { openrouter: { provider: servedBy } } }),
        warnings: []
      } as any;
    }
  });
  return { model, description: { backend: 'openrouter', model: 'fake/generator', provider: 'fake-provider' } };
}

describe('query translator', () => {
  it('asks for the other language with the fixed settings and returns the first clean line', async () => {
    const seen: any[] = [];
    const translate = createQueryTranslator(generatorReplying('"Mikor van az Egyetem Napja?"\n(translation)', seen));
    expect(await translate('When is the University Day?', 'en', 'hu')).toBe('Mikor van az Egyetem Napja?');
    const system = seen[0].prompt.find((m: any) => m.role === 'system').content as string;
    expect(system).toContain('Translate the English question of a university student into Hungarian');
    expect(seen[0].temperature).toBe(0);
    // The endpoint reasons on every call; minimal reasoning with room for it keeps the reply from being empty
    expect(seen[0].providerOptions).toEqual(MINIMAL_REASONING_OPTIONS);
    expect(seen[0].maxOutputTokens).toBe(1000);
    expect(JSON.stringify(seen[0].prompt)).toContain('When is the University Day?');
  });

  it('names the direction and keeps codes, numbers and dates', () => {
    const prompt = translationSystemPrompt('hu', 'en');
    expect(prompt).toContain('Hungarian question of a university student into English');
    expect(prompt).toContain('Keep subject codes');
    expect(prompt).toContain('do not answer it');
  });

  it('gives null for an empty reply', async () => {
    expect(cleanTranslation('  \n ')).toBeNull();
    expect(cleanTranslation('„Mennyi a díj?”')).toBe('Mennyi a díj?');
    expect(await createQueryTranslator(generatorReplying(''))('x', 'hu', 'en')).toBeNull();
  });

  it('names the endpoint that served the translation when the response names it', async () => {
    expect(await createServedQueryTranslator(generatorReplying('Mennyi a díj?', [], 'near-ai/fp8'))('What is the fee?', 'en', 'hu')).toEqual({ text: 'Mennyi a díj?', servedBy: 'near-ai/fp8' });
    expect(await createServedQueryTranslator(generatorReplying('Mennyi a díj?'))('What is the fee?', 'en', 'hu')).toEqual({ text: 'Mennyi a díj?', servedBy: null });
  });

  it('goes through the payload guard while the student has a Neptun link', async () => {
    const seen: any[] = [];
    const translate = createQueryTranslator(generatorReplying('Mikor vizsgázik ABC123?', seen), { secrets: () => ({ tokens: ['tok-secret'], identifiers: ['ABC123'] }) });
    await expect(translate('When does abc123 take the exam?', 'en', 'hu')).rejects.toBeInstanceOf(PayloadRefusedError);
    expect(seen).toHaveLength(0);
    expect(await translate('When is the exam period?', 'en', 'hu')).toBe('Mikor vizsgázik ABC123?');
    expect(seen).toHaveLength(1);
  });
});
