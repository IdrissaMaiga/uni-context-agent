import { describe, expect, it } from 'vitest';
import { blockOffsets, normalisedBlockTexts, normalisedDocumentText } from './document-text.ts';

describe('normalised document text', () => {
  const blocks = [
    { type: 'heading' as const, level: 1, text: '45. § A Vizsga', page: 1 },
    { type: 'table_row' as const, cells: ['Hétfő', '9:00'], page: 1 },
    { type: 'paragraph' as const, text: 'Második  bekezdés.', page: 2 }
  ];

  it('normalises each block and joins them with one space', () => {
    expect(normalisedBlockTexts(blocks)).toEqual(['45. § a vizsga', 'hétfő | 9:00', 'második bekezdés.']);
    expect(normalisedDocumentText(blocks)).toBe('45. § a vizsga hétfő | 9:00 második bekezdés.');
  });

  it('gives every block its start offset in that text', () => {
    const texts = normalisedBlockTexts(blocks);
    const offsets = blockOffsets(texts);
    expect(offsets).toEqual([0, 15, 28]);
    const text = normalisedDocumentText(blocks);
    texts.forEach((blockText, i) => expect(text.slice(offsets[i], offsets[i]! + blockText.length)).toBe(blockText));
    expect(blockOffsets([])).toEqual([]);
  });
});
