import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { blockText, type Block } from '@rag/shared';
import { curriculumRecords, isCurriculumHeader } from './curriculum.ts';
import { parseDocument } from './index.ts';

// The fixtures are rows of the frozen block dump (tanterv-minf-bsc-nappali-f.pdf and .xlsx), written
// as the width of the row and its non-empty cells by column index.
const cells = (width: number, filled: Record<number, string>) => Array.from({ length: width }, (_, i) => filled[i] ?? '');
const header = (width: number, filled: Record<number, string>, page: number | null = 1): Block => ({ type: 'table_header', cells: cells(width, filled), page });
const row = (width: number, filled: Record<number, string>, page: number | null = 1): Block => ({ type: 'table_row', cells: cells(width, filled), page });
const leaf = (from: number, groups: number) => Object.fromEntries(Array.from({ length: groups * 5 }, (_, i) => [from + i, ['ea', 'tgy', 'l', 'k', 'kr'][i % 5]!]));
const texts = (blocks: Block[]) => blocks.map(blockText);

describe('curriculumRecords, PDF page 1', () => {
  const W = 47;
  const blocks: Block[] = [
    { type: 'heading', level: 1, text: 'BSc Mintatanterv Nappali tagozat', page: 1 },
    header(W, { 1: 'Kód', 2: 'Tantárgyak', 3: 'Tantárgyfelelős', 4: 'heti', 5: 'kredit', 6: 'Félévek', 42: 'Előtanulmány', 44: 'Előtanulmány', 46: 'Előtanulmány' }),
    row(W, { 1: 'Kód', 2: 'Tantárgyak', 3: 'Tantárgyfelelős', 4: 'óra', 5: 'kredit', 8: '1.', 13: '2.', 18: '3.', 23: '4.', 28: '5.', 33: '6.', 38: '7.', 42: 'Előtanulmány', 44: 'Előtanulmány', 46: 'Előtanulmány' }),
    row(W, leaf(6, 7)),
    row(W, { 1: 'Természettudományos alapismeretek összesen (40-45):', 4: '35', 5: '42', 6: '6', 7: '7', 8: '0', 10: '17' }),
    row(W, { 0: '21.', 1: 'NSXAA1HBNF', 2: 'Algoritmusok és adatszerkezetek*', 3: 'Prof. Dr. Szénási Sándor', 4: '5', 5: '5', 16: '3', 17: '0', 18: '2', 19: 'v', 20: '5', 41: '18.', 42: 'NSXSFAHBNF' }),
    row(W, { 0: '30.', 1: 'NBXSS1HBNF', 2: 'Szakmai szigorlat', 3: 'Prof. Dr. Kovács Levente', 4: '0', 5: '0', 21: '0', 22: '0', 23: '0', 24: 's', 25: '0', 41: '21.', 42: 'NSXAA1HBNF', 43: '23.', 44: 'NKXDR1HBNF', 45: '20.', 46: 'NKXEL1HBNF' }),
    row(W, { 0: '37.', 1: 'NDDSD1HBNF', 2: 'Szakdolgozat', 3: 'Prof. Dr. Kovács Levente', 4: '0', 5: '15', 36: '0', 37: '0', 38: '0', 39: 'é', 40: '15', 41: '36.', 42: 'NDPPM2HBNF' }),
    row(W, { 0: '41.', 2: '2 Kritériumtárgy I. (angol vagy német)', 4: '2', 5: '4', 26: '2', 27: '0', 28: '0', 29: 'v', 30: '4' }),
    { type: 'paragraph', text: 'Tanterv - Nappali', page: 1 }
  ];

  it('rewrites each subject row as a record with its column names', () => {
    const out = texts(curriculumRecords(blocks));
    expect(out[5]).toBe('21. NSXAA1HBNF Algoritmusok és adatszerkezetek* | Tantárgyfelelős: Prof. Dr. Szénási Sándor | heti óra: 5 | kredit: 5 | 3. félév: ea 3, tgy 0, l 2, k v, kr 5 | Előtanulmány: 18. NSXSFAHBNF');
    expect(out[6]).toBe('30. NBXSS1HBNF Szakmai szigorlat | Tantárgyfelelős: Prof. Dr. Kovács Levente | heti óra: 0 | kredit: 0 | 4. félév: ea 0, tgy 0, l 0, k s, kr 0 | Előtanulmány: 21. NSXAA1HBNF, 23. NKXDR1HBNF, 20. NKXEL1HBNF');
    // The group of the last semester touches the prerequisite cells
    expect(out[7]).toBe('37. NDDSD1HBNF Szakdolgozat | Tantárgyfelelős: Prof. Dr. Kovács Levente | heti óra: 0 | kredit: 15 | 7. félév: ea 0, tgy 0, l 0, k é, kr 15 | Előtanulmány: 36. NDPPM2HBNF');
  });

  it('keeps the header, the header rows, totals, rows without a code and other blocks as they are', () => {
    const out = curriculumRecords(blocks);
    for (const index of [0, 1, 2, 3, 4, 8, 9]) expect(out[index]).toEqual(blocks[index]);
    expect(out[5]!.page).toBe(1);
    expect(out[5]!.type).toBe('table_row');
  });
});

describe('curriculumRecords, PDF page 2 with irregular semester spacing', () => {
  const W = 41;
  const blocks: Block[] = [
    header(W, { 1: 'Kód', 2: 'Tantárgyak', 3: 'Tantárgyfelelős', 4: 'heti', 5: 'kredit', 6: 'Félévek', 38: 'Előtanulmány', 39: 'Előtanulmány', 40: 'Előtanulmány' }, 2),
    row(W, { 1: 'Kód', 2: 'Tantárgyak', 3: 'Tantárgyfelelős', 4: 'óra', 5: 'kredit', 8: '1.', 12: '2.', 16: '3.', 20: '4.', 24: '5.', 29: '6.', 34: '7.', 38: 'Előtanulmány', 39: 'Előtanulmány', 40: 'Előtanulmány' }, 2),
    row(W, { 1: '3,4 Specializációk' }, 2),
    row(W, { 0: '43.', 1: 'NBXIT1HBNF', 2: 'Irányítástechnika', 3: 'Prof. Dr. Kovács Levente', 4: '3', 5: '5', 22: '1', 23: '0', 24: '2', 25: 'é', 26: '5', 37: '27.', 38: 'NBXRE1HBNF' }, 2),
    row(W, { 0: '45.', 1: 'NBXRT1HBNF', 2: 'Robottechnika alapjai', 3: 'Prof. Dr. Galambos Péter', 4: '5', 5: '6', 27: '5', 28: '0', 29: '0', 30: 'v', 31: '6', 37: '43.', 38: 'NBXIT1HBNF' }, 2),
    row(W, { 0: '66.', 1: 'NBXFR1HBNF', 2: 'Fejlett robotprogramozás ROS környezetben', 3: 'Prof. Dr. Galambos Péter', 4: '4', 5: '5', 32: '1', 33: '0', 34: '3', 35: 'é', 36: '5', 37: '21.', 38: 'NSXAA1HBNF' }, 2)
  ];

  it('places each semester group under the semester number nearest to its centre', () => {
    const out = texts(curriculumRecords(blocks));
    expect(out[3]).toBe('43. NBXIT1HBNF Irányítástechnika | Tantárgyfelelős: Prof. Dr. Kovács Levente | heti óra: 3 | kredit: 5 | 5. félév: ea 1, tgy 0, l 2, k é, kr 5 | Előtanulmány: 27. NBXRE1HBNF');
    expect(out[4]).toBe('45. NBXRT1HBNF Robottechnika alapjai | Tantárgyfelelős: Prof. Dr. Galambos Péter | heti óra: 5 | kredit: 6 | 6. félév: ea 5, tgy 0, l 0, k v, kr 6 | Előtanulmány: 43. NBXIT1HBNF');
    expect(out[5]).toBe('66. NBXFR1HBNF Fejlett robotprogramozás ROS környezetben | Tantárgyfelelős: Prof. Dr. Galambos Péter | heti óra: 4 | kredit: 5 | 7. félév: ea 1, tgy 0, l 3, k é, kr 5 | Előtanulmány: 21. NSXAA1HBNF');
    expect(curriculumRecords(blocks)[2]).toEqual(blocks[2]);
  });

  it('keeps a row whose group is far from every semester number', () => {
    const W2 = 60;
    const far: Block[] = [
      header(W2, { 1: 'Kód', 2: 'Tantárgyak', 3: 'kredit', 4: 'Félévek' }),
      row(W2, { 1: 'Kód', 2: 'Tantárgyak', 8: '1.', 13: '2.' }),
      row(W2, { 0: '1.', 1: 'NSXAA1HBNF', 2: 'Algoritmusok', 3: '5', 40: '3', 41: '0', 42: '2', 43: 'v', 44: '5' })
    ];
    expect(curriculumRecords(far)).toEqual(far);
  });
});

describe('curriculumRecords, XLSX', () => {
  const W = 45;
  const semesters = Object.fromEntries(Array.from({ length: 35 }, (_, i) => [6 + i, i % 5 === 2 ? `Félévek ${Math.floor(i / 5) + 1}.` : 'Félévek']));
  const blocks: Block[] = [
    header(W, { 1: 'Kód', 2: 'Tantárgyak', 3: 'Tantárgyfelelős', 4: 'heti óra', 5: 'kredit', ...semesters, 42: 'Előtanulmány', 44: 'Előtanulmány' }, null),
    row(W, leaf(6, 7), null),
    row(W, { 1: 'Természettudományos alapismeretek összesen (40-45):', 2: 'Természettudományos alapismeretek összesen (40-45):', 4: '35', 5: '42' }, null),
    row(W, { 0: '9.', 1: 'GTTTS1HBNF', 2: 'Testnevelés 1', 4: '1', 5: '1', 6: '0', 7: '1', 8: '0', 9: 'é', 10: '1' }, null),
    row(W, { 0: '21.', 1: 'NSXAA1HBNF', 2: 'Algoritmusok és adatszerkezetek *', 3: 'Prof. Dr. Szénási Sándor', 4: '5', 5: '5', 16: '3', 17: '0', 18: '2', 19: 'v', 20: '5', 41: '18.', 42: 'NSXSFAHBNF' }, null),
    row(W, { 0: '* e-learning blended formában indul' }, null)
  ];

  it('reads the semester number from the merged header cell', () => {
    expect(blocks[0]!.type === 'table_header' && blocks[0]!.cells[8]).toBe('Félévek 1.');
    const out = texts(curriculumRecords(blocks));
    expect(out[3]).toBe('9. GTTTS1HBNF Testnevelés 1 | heti óra: 1 | kredit: 1 | 1. félév: ea 0, tgy 1, l 0, k é, kr 1');
    expect(out[4]).toBe('21. NSXAA1HBNF Algoritmusok és adatszerkezetek * | Tantárgyfelelős: Prof. Dr. Szénási Sándor | heti óra: 5 | kredit: 5 | 3. félév: ea 3, tgy 0, l 2, k v, kr 5 | Előtanulmány: 18. NSXSFAHBNF');
    for (const index of [0, 1, 2, 5]) expect(curriculumRecords(blocks)[index]).toEqual(blocks[index]);
  });

  it('continues the layout into a table whose header is the sub-header row of the preceding one', () => {
    const W2 = 46;
    const sub = { ...leaf(7, 7), 43: 'Kód', 45: 'Kód' };
    const semesters2 = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [7 + i, i % 5 === 2 ? `Félévek ${Math.floor(i / 5) + 1}.` : 'Félévek']));
    const twoTables: Block[] = [
      header(W2, { 1: 'Kód', 2: 'Tantárgyak', 3: 'Tárgyfelelős', 4: 'Oktató(k)', 5: 'heti óra', 6: 'kredit', ...semesters2, 39: '7.', 43: 'Előtanulmány', 45: 'Előtanulmány' }, null),
      row(W2, sub, null),
      row(W2, { 0: '43.', 1: 'NBXIT1HBNF', 2: 'Irányítástechnika', 3: 'Prof. Kovács Levente', 5: '3', 6: '5', 27: '1', 28: '0', 29: '2', 30: 'é', 31: '5', 42: '27.', 43: 'NBXRE1HBNF' }, null),
      { type: 'paragraph', text: 'óra 1. 2. 3. 4. 5. 6. 7.', page: null },
      header(W2, sub, null),
      row(W2, { 1: 'Specializációk 1,2', 2: 'Specializációk 1,2' }, null),
      row(W2, { 0: '66.', 1: 'NBXFR1HBNF', 2: 'Fejlett robotprogramozás ROS környezetben', 3: 'Dr. Galambos Péter', 4: 'Nagy Tamás Dániel', 5: '4', 6: '5', 37: '1', 38: '0', 39: '3', 40: 'é', 41: '5', 42: '21.', 43: 'NSXAA1HBNF' }, null)
    ];
    const out = texts(curriculumRecords(twoTables));
    expect(out[2]).toBe('43. NBXIT1HBNF Irányítástechnika | Tárgyfelelős: Prof. Kovács Levente | heti óra: 3 | kredit: 5 | 5. félév: ea 1, tgy 0, l 2, k é, kr 5 | Előtanulmány: 27. NBXRE1HBNF');
    expect(out[6]).toBe('66. NBXFR1HBNF Fejlett robotprogramozás ROS környezetben | Tárgyfelelős: Dr. Galambos Péter | Oktató(k): Nagy Tamás Dániel | heti óra: 4 | kredit: 5 | 7. félév: ea 1, tgy 0, l 3, k é, kr 5 | Előtanulmány: 21. NSXAA1HBNF');
    for (const index of [0, 1, 3, 4, 5]) expect(curriculumRecords(twoTables)[index]).toEqual(twoTables[index]);
    // Without a curriculum table before it, the same header is not recognised
    expect(curriculumRecords(twoTables.slice(4))).toEqual(twoTables.slice(4));
  });

  it('is applied by parseDocument only when the option is set', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('MI BSc F tanterv');
    sheet.addRow(['Ssz.', 'Kód', 'Tantárgyak', 'kredit', 'Félévek', 'Félévek', 'Félévek 1.', 'Félévek', 'Félévek', 'Előtanulmány', 'Előtanulmány']);
    sheet.addRow(['21.', 'NSXAA1HBNF', 'Algoritmusok és adatszerkezetek', 5, 3, 0, 2, 'v', 5, '18.', 'NSXSFAHBNF']);
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());

    const plain = await parseDocument(bytes);
    const records = await parseDocument(bytes, { curriculumRecords: true });
    expect(plain.blocks.map(blockText)).toContain('21. | NSXAA1HBNF | Algoritmusok és adatszerkezetek | 5 | 3 | 0 | 2 | v | 5 | 18. | NSXSFAHBNF');
    expect(records.blocks.map(blockText)).toContain('21. NSXAA1HBNF Algoritmusok és adatszerkezetek | kredit: 5 | 1. félév: ea 3, tgy 0, l 2, k v, kr 5 | Előtanulmány: 18. NSXSFAHBNF');
    expect(records.blocks.length).toBe(plain.blocks.length);
  });
});

describe('curriculumRecords leaves other tables alone', () => {
  it('does not recognise a regulation table read from justified text', () => {
    // Shaped like the tables the PDF parser reads out of the study regulation: codes, numbers and
    // short letters occur, but the header names no Tantárgyak and no semesters
    const blocks: Block[] = [
      { type: 'table_header', cells: ['Kód', 'Megnevezés', 'kredit', 'Követelmény'], page: 12 },
      { type: 'table_row', cells: ['NSXAA1HBNF', 'Algoritmusok', '5', 'v'], page: 12 },
      { type: 'table_row', cells: ['(3) A hallgató', '2', '0', '2', 'v', '5', 'a kreditet'], page: 12 },
      { type: 'table_header', cells: ['a)', 'Félév', 'kredit', 'pont'], page: 13 },
      { type: 'table_row', cells: ['1.', '3', '0', '2', 'é', '5'], page: 13 }
    ];
    expect(isCurriculumHeader(blocks[0]!.type === 'table_header' ? blocks[0]!.cells : [])).toBe(false);
    expect(curriculumRecords(blocks)).toEqual(blocks);
  });

  it('keeps a subject row with a cell it cannot account for', () => {
    const W = 20;
    const blocks: Block[] = [
      header(W, { 1: 'Kód', 2: 'Tantárgyak', 3: 'kredit', 4: 'Félévek', 18: 'Előtanulmány' }),
      row(W, { 1: 'Kód', 2: 'Tantárgyak', 6: '1.', 12: '2.' }),
      // a stray word between the semesters
      row(W, { 0: '1.', 1: 'NSXAA1HBNF', 2: 'Algoritmusok', 3: '5', 4: '3', 5: '0', 6: '2', 7: 'v', 8: '5', 10: 'lásd' }),
      // a prerequisite between two semester groups
      row(W, { 0: '2.', 1: 'NSXHA1HBNF', 2: 'Haladó', 3: '5', 4: '3', 5: '0', 6: '2', 7: 'v', 8: '5', 9: '18.', 10: '1', 11: '0', 12: '1', 13: 'é', 14: '2' }),
      // a code-like value outside the Kód column only
      row(W, { 0: '3.', 2: 'NSXAA1HBNF', 3: '5', 9: '3', 10: '0', 11: '2', 12: 'v', 13: '5' })
    ];
    const out = curriculumRecords(blocks);
    expect(out).toEqual(blocks);
  });
});
