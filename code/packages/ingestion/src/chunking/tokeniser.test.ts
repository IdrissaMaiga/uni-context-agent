import { XLM_R_TOKENISER } from '@rag/shared';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { alignPieces, loadTokeniser, parseTokeniserId, type Tokeniser } from './tokeniser.ts';

const SENTENCE = 'A hallgató a 45. § (2) bekezdése szerint NSXSFAHBNF kódú tárgyat vesz fel.  Félév: 2026/27/1.';

describe('pinned XLM-R tokeniser', () => {
  let tokeniser: Tokeniser;
  beforeAll(async () => {
    tokeniser = await loadTokeniser();
  });

  it('gives up a download of a missing file that takes longer than its time limit', async () => {
    // A Hub that never answers: the request ends only when its signal aborts it
    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))) as typeof fetch;
    const cacheDir = mkdtempSync(join(tmpdir(), 'rag-tokeniser-'));
    await expect(loadTokeniser(XLM_R_TOKENISER, { cacheDir, fetch: hanging, timeoutMs: 50 })).rejects.toThrow(/took longer than 0.05 s/u);
  });

  it('parses the tokeniser id into repository and revision', () => {
    expect(parseTokeniserId(XLM_R_TOKENISER)).toEqual({ repository: 'FacebookAI/xlm-roberta-base', revision: 'e73636d4f797dec63c3081bb6ed5c7b0bb3f2089' });
    expect(() => parseTokeniserId('xlm-roberta-base')).toThrow();
    expect(() => parseTokeniserId('FacebookAI/xlm-roberta-base@main')).toThrow();
  });

  it('counts the SentencePiece pieces without special tokens', () => {
    expect(tokeniser.id).toBe(XLM_R_TOKENISER);
    expect(tokeniser.countTokens(SENTENCE)).toBe(33);
    expect(tokeniser.countTokens('')).toBe(0);
    expect(tokeniser.countTokens('passage: ')).toBe(2);
  });

  it('gives every piece a span that maps back to the text', () => {
    const { pieces, spans } = tokeniser.tokenise(SENTENCE);
    expect(pieces).toHaveLength(spans.length);
    expect(pieces.slice(0, 4)).toEqual(['▁A', '▁', 'hallgató', '▁a']);
    pieces.forEach((piece, i) => {
      const bare = piece.replace(/^▁/, '');
      expect(SENTENCE.slice(spans[i]!.start, spans[i]!.end)).toBe(bare);
    });
    // Spans are ordered and never overlap
    for (let i = 1; i < spans.length; i++) expect(spans[i]!.start).toBeGreaterThanOrEqual(spans[i - 1]!.end);
    expect(SENTENCE.slice(spans[0]!.start, spans[spans.length - 1]!.end)).toBe(SENTENCE.trim());
  });

  it('maps pieces through the normaliser: a ligature and a non-breaking space keep their original span', () => {
    const text = 'ﬁzetési kötelezettség';
    const { pieces, spans } = tokeniser.tokenise(text);
    expect(pieces[0]).toBe('▁');
    expect(pieces[1]).toBe('fizetés');
    expect(text.slice(spans[1]!.start, spans[1]!.end)).toBe('ﬁzetés');
    expect(text.slice(spans[spans.length - 1]!.start, spans[spans.length - 1]!.end)).toBe(pieces[pieces.length - 1]!.replace(/^▁/, ''));
  });

  it('marks word starts', () => {
    const { pieces } = tokeniser.tokenise('hallgatók vizsgáznak');
    expect(pieces).toEqual(['▁', 'hallgató', 'k', '▁viz', 's', 'gá', 'znak']);
    expect(pieces.map((_, i) => tokeniser.isWordStart(pieces, i))).toEqual([true, false, false, true, false, false, false]);
  });

  it('aligns unknown and unmatched pieces without losing its place', () => {
    const identity = (c: string) => c;
    expect(alignPieces('ab cd', ['▁ab', '▁cd'], identity)).toEqual([{ start: 0, end: 2 }, { start: 3, end: 5 }]);
    expect(alignPieces('a\u0001b', ['▁a', '<unk>', 'b'], identity)).toEqual([{ start: 0, end: 1 }, { start: 1, end: 2 }, { start: 2, end: 3 }]);
    expect(alignPieces('x y', ['▁x', '▁zz', '▁y'], identity)).toEqual([{ start: 0, end: 1 }, { start: 2, end: 2 }, { start: 2, end: 3 }]);
    expect(alignPieces('', [], identity)).toEqual([]);
  });
});
