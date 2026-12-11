import { describe, expect, it } from 'vitest';
import type { SpanTokeniser } from '@rag/retrieval';
import { createRerankTokeniserSource, RERANK_TOKENISER_RETRY_MS } from './rerank-tokeniser.ts';

// The tokeniser of the reranker: a failed load leaves the reranker with whole chunks and is tried
// again no sooner than five minutes later, not on every request

const tokeniser: SpanTokeniser = { tokenise: (text: string) => ({ spans: [{ start: 0, end: text.length }] }) };

describe('rerank tokeniser', () => {
  it('answers undefined after a failed load, retries only after the pause, and keeps a loaded tokeniser', async () => {
    let clock = 0;
    let attempts = 0;
    let online = false;
    const warnings: string[] = [];
    const source = createRerankTokeniserSource(
      async () => {
        attempts++;
        if (!online) throw new Error('Fetching tokenizer.json took longer than 20 s');
        return tokeniser;
      },
      { now: () => clock, warn: error => void warnings.push(error.message) }
    );
    expect(await source.wait()).toBeUndefined();
    expect(warnings).toEqual(['Fetching tokenizer.json took longer than 20 s']);
    // Requests within the pause neither wait nor load again
    online = true;
    clock += RERANK_TOKENISER_RETRY_MS - 1;
    expect(source.loaded()).toBeUndefined();
    expect(await source.wait()).toBeUndefined();
    expect(attempts).toBe(1);
    // After it, a request starts the load in the background and a later one has the tokeniser
    clock += 1;
    expect(source.loaded()).toBeUndefined();
    expect(attempts).toBe(2);
    await Promise.resolve();
    await Promise.resolve();
    expect(source.loaded()).toBe(tokeniser);
    expect(await source.wait()).toBe(tokeniser);
    expect(attempts).toBe(2);
  });

  it('shares one running load between the requests that wait for it', async () => {
    let attempts = 0;
    const source = createRerankTokeniserSource(async () => (attempts++, tokeniser));
    const [first, second] = await Promise.all([source.wait(), source.wait()]);
    expect(first).toBe(tokeniser);
    expect(second).toBe(tokeniser);
    expect(attempts).toBe(1);
  });
});
