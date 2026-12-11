import { describe, expect, it } from 'vitest';
import { blockOffsets, normalisedBlockTexts, normalisedDocumentText, type Block, type ParsedDocument } from '@rag/shared';
import { recordsView } from './records.ts';

const W = 47;
const cells = (filled: Record<number, string>) => Array.from({ length: W }, (_, i) => filled[i] ?? '');
const leaf = Object.fromEntries(Array.from({ length: 35 }, (_, i) => [6 + i, ['ea', 'tgy', 'l', 'k', 'kr'][i % 5]!]));
const blocks: Block[] = [
  { type: 'heading', level: 1, text: 'BSc Mintatanterv Nappali tagozat', page: 1 },
  { type: 'table_header', cells: cells({ 1: 'Kód', 2: 'Tantárgyak', 3: 'Tantárgyfelelős', 4: 'heti', 5: 'kredit', 6: 'Félévek', 42: 'Előtanulmány', 44: 'Előtanulmány', 46: 'Előtanulmány' }), page: 1 },
  { type: 'table_row', cells: cells({ 1: 'Kód', 2: 'Tantárgyak', 3: 'Tantárgyfelelős', 4: 'óra', 5: 'kredit', 8: '1.', 13: '2.', 18: '3.', 23: '4.', 28: '5.', 33: '6.', 38: '7.', 42: 'Előtanulmány', 44: 'Előtanulmány', 46: 'Előtanulmány' }), page: 1 },
  { type: 'table_row', cells: cells(leaf), page: 1 },
  { type: 'table_row', cells: cells({ 0: '21.', 1: 'NSXAA1HBNF', 2: 'Algoritmusok és adatszerkezetek*', 3: 'Prof. Dr. Szénási Sándor', 4: '5', 5: '5', 16: '3', 17: '0', 18: '2', 19: 'v', 20: '5', 41: '18.', 42: 'NSXSFAHBNF' }), page: 1 },
  { type: 'paragraph', text: 'Tanterv - Nappali', page: 1 }
];
const parsed = { blocks } as unknown as ParsedDocument;

describe('recordsView', () => {
  it('is null for a document without a curriculum table', () => {
    expect(recordsView({ blocks: [blocks[0]!, blocks[5]!] } as unknown as ParsedDocument)).toBeNull();
  });

  it('maps the span of a whole record onto the span of the stored row, and other blocks by their offset', () => {
    const view = recordsView(parsed)!;
    expect(view.rewritten).toBe(1);
    const stored = normalisedBlockTexts(blocks);
    const storedAt = blockOffsets(stored);
    const records = normalisedBlockTexts(view.parsed.blocks);
    const recordsAt = blockOffsets(records);
    expect(records[4]).toContain('3. félév: ea 3, tgy 0, l 2, k v, kr 5');
    // The record as a whole covers exactly the stored row
    expect(view.mapStart(recordsAt[4]!)).toBe(storedAt[4]);
    expect(view.mapEnd(recordsAt[4]! + records[4]!.length)).toBe(storedAt[4]! + stored[4]!.length);
    // A span in an unchanged block keeps its place in the stored text
    expect(view.mapStart(recordsAt[5]! + 3)).toBe(storedAt[5]! + 3);
    expect(view.mapEnd(recordsAt[5]! + records[5]!.length)).toBe(normalisedDocumentText(blocks).length);
    expect(view.mapStart(recordsAt[1]!)).toBe(storedAt[1]);
    // Inside a record the mapping is monotone and stays inside the stored row
    const inside = [0, 10, 50, records[4]!.length - 1].map(at => view.mapStart(recordsAt[4]! + at));
    expect([...inside].sort((x, y) => x - y)).toEqual(inside);
    for (const at of inside) expect(at >= storedAt[4]! && at <= storedAt[4]! + stored[4]!.length).toBe(true);
  });
});
