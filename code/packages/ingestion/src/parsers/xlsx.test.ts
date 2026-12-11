import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { ParsedDocumentSchema } from '@rag/shared';
import { parseXlsx } from './xlsx.ts';
import { detectFormat, parseDocument } from './index.ts';

// Excel keeps a time of day as a date on 1899-12-30; exceljs reads and writes it as UTC
const time = (h: number, m: number) => new Date(Date.UTC(1899, 11, 30, h, m));

async function toBytes(workbook: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

async function timetable(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('BSc 1. évf');
  sheet.addRow(['2026/27/1. félév – Mérnökinformatikus BSc nappali']);
  sheet.mergeCells('A1:F1');
  sheet.addRow([]);
  sheet.addRow(['Nap', 'Kezdés', 'Vége', 'Tárgy', 'Csoport', 'Terem']);
  sheet.addRow(['Hétfő', time(8, 0), time(9, 30), 'Matematika I', 'E1', 'BA.1.32']);
  sheet.addRow([null, time(9, 45), time(11, 15), { richText: [{ text: 'Programozás ' }, { text: 'I', font: { bold: true } }] }, 'L2', 'BA.2.11']);
  sheet.mergeCells('A4:A5');
  sheet.addRow(['Kedd', time(10, 0), time(11, 30), { text: 'Fizika', hyperlink: 'https://nik.uni-obuda.hu/targy/fizika' }, 'E1', 'F.09']);
  const hidden = sheet.addRow(['Szerda', time(8, 0), time(9, 30), 'Rejtett sor', 'X', 'X']);
  hidden.hidden = true;
  sheet.addRow(['Csütörtök', time(12, 0), time(13, 30), 'Digitális technika', 'E2', { formula: 'CONCATENATE("BA.","1.10")', result: 'BA.1.10' }]);
  for (const col of [2, 3]) sheet.getColumn(col).numFmt = 'hh:mm';
  return toBytes(workbook);
}

describe('parseXlsx', () => {
  it('reads a timetable row as record, with the semester title, the header and merged days', async () => {
    const parsed = await parseXlsx(await timetable());

    expect(ParsedDocumentSchema.parse(parsed)).toEqual(parsed);
    expect(parsed.pageCount).toBeNull();
    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'BSc 1. évf', page: null },
      { type: 'paragraph', text: '2026/27/1. félév – Mérnökinformatikus BSc nappali', page: null },
      { type: 'table_header', cells: ['Nap', 'Kezdés', 'Vége', 'Tárgy', 'Csoport', 'Terem'], page: null },
      { type: 'table_row', cells: ['Hétfő', '08:00', '09:30', 'Matematika I', 'E1', 'BA.1.32'], page: null },
      { type: 'table_row', cells: ['Hétfő', '09:45', '11:15', 'Programozás I', 'L2', 'BA.2.11'], page: null },
      { type: 'table_row', cells: ['Kedd', '10:00', '11:30', 'Fizika', 'E1', 'F.09'], page: null },
      { type: 'table_row', cells: ['Csütörtök', '12:00', '13:30', 'Digitális technika', 'E2', 'BA.1.10'], page: null }
    ]);
  });

  it('reads every visible sheet, keeps empty cells in place and skips hidden sheets', async () => {
    const workbook = new ExcelJS.Workbook();
    const credits = workbook.addWorksheet('Tanterv');
    credits.addRow(['Kód', 'Tárgy', 'Kredit', 'Félév']);
    credits.addRow(['NAIMA1', 'Matematika I', 6, 1]);
    credits.addRow(['NAIPR1', 'Programozás I', 6, null]);
    credits.addRow(['NAIRE', 'Szakdolgozat', 15, 7]);
    const lookup = workbook.addWorksheet('Lookup');
    lookup.addRow(['internal', 'data']);
    lookup.state = 'hidden';
    const calendar = workbook.addWorksheet('Naptár');
    calendar.addRow(['Esemény', 'Dátum']);
    calendar.addRow(['Szorgalmi időszak kezdete', new Date(Date.UTC(2026, 7, 31))]);
    calendar.addRow(['Vizsgajelentkezés zárása', new Date(Date.UTC(2026, 11, 13, 23, 59))]);

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.warnings).toEqual(['xlsx: hidden sheet "Lookup" skipped']);
    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'Tanterv', page: null },
      { type: 'table_header', cells: ['Kód', 'Tárgy', 'Kredit', 'Félév'], page: null },
      { type: 'table_row', cells: ['NAIMA1', 'Matematika I', '6', '1'], page: null },
      { type: 'table_row', cells: ['NAIPR1', 'Programozás I', '6', ''], page: null },
      { type: 'table_row', cells: ['NAIRE', 'Szakdolgozat', '15', '7'], page: null },
      { type: 'heading', level: 2, text: 'Naptár', page: null },
      { type: 'table_header', cells: ['Esemény', 'Dátum'], page: null },
      { type: 'table_row', cells: ['Szorgalmi időszak kezdete', '2026-08-31'], page: null },
      { type: 'table_row', cells: ['Vizsgajelentkezés zárása', '2026-12-13 23:59'], page: null }
    ]);
  });

  it('emits rows without a header when no row qualifies, and skips empty sheets', async () => {
    const workbook = new ExcelJS.Workbook();
    const numbers = workbook.addWorksheet('Számok');
    numbers.addRow([1, 2.5, 0.1 + 0.2]);
    numbers.addRow([4, 5, 6]);
    workbook.addWorksheet('Üres');

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'Számok', page: null },
      { type: 'table_row', cells: ['1', '2.5', '0.3'], page: null },
      { type: 'table_row', cells: ['4', '5', '6'], page: null }
    ]);
  });

  it('reads several titled tables in one sheet, separated by empty rows', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.title = 'NIK órarend 2026/27/1';
    const sheet = workbook.addWorksheet('Nappali');
    sheet.addRow(['Mérnökinformatikus BSc 1. évfolyam']);
    sheet.addRow(['Nap', 'Idő', 'Tárgy', 'Terem']);
    sheet.addRow(['Hétfő', '08:00-09:30', 'Matematika I', 'BA.1.32']);
    sheet.addRow([]);
    sheet.addRow(['Mérnökinformatikus BSc 2. évfolyam']);
    sheet.addRow(['Nap', 'Idő', 'Tárgy', 'Terem']);
    sheet.addRow(['Kedd', '10:00-11:30', 'Adatbázisok', 'F.09']);
    sheet.addRow([]);
    sheet.addRow(['Megjegyzés: a változások a Neptunban jelennek meg.']);

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 1, text: 'NIK órarend 2026/27/1', page: null },
      { type: 'heading', level: 2, text: 'Nappali', page: null },
      { type: 'paragraph', text: 'Mérnökinformatikus BSc 1. évfolyam', page: null },
      { type: 'table_header', cells: ['Nap', 'Idő', 'Tárgy', 'Terem'], page: null },
      { type: 'table_row', cells: ['Hétfő', '08:00-09:30', 'Matematika I', 'BA.1.32'], page: null },
      { type: 'paragraph', text: 'Mérnökinformatikus BSc 2. évfolyam', page: null },
      { type: 'table_header', cells: ['Nap', 'Idő', 'Tárgy', 'Terem'], page: null },
      { type: 'table_row', cells: ['Kedd', '10:00-11:30', 'Adatbázisok', 'F.09'], page: null },
      { type: 'paragraph', text: 'Megjegyzés: a változások a Neptunban jelennek meg.', page: null }
    ]);
  });

  it('combines a two-row header with a heading merged over sub-headings', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Órarend');
    sheet.addRow(['Tárgy', 'Időpont', null, 'Terem']);
    sheet.mergeCells('B1:C1');
    sheet.addRow(['Tárgy', 'Kezdés', 'Vége', 'Terem']);
    sheet.mergeCells('A1:A2');
    sheet.mergeCells('D1:D2');
    sheet.addRow(['Fizika', time(10, 0), time(11, 30), 'F.09']);
    sheet.addRow(['Kémia', time(12, 0), time(13, 30), 'F.10']);
    for (const col of [2, 3]) sheet.getColumn(col).numFmt = 'hh:mm';

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'Órarend', page: null },
      { type: 'table_header', cells: ['Tárgy', 'Időpont Kezdés', 'Időpont Vége', 'Terem'], page: null },
      { type: 'table_row', cells: ['Fizika', '10:00', '11:30', 'F.09'], page: null },
      { type: 'table_row', cells: ['Kémia', '12:00', '13:30', 'F.10'], page: null }
    ]);
  });

  it('turns a grid timetable into one record per lesson: time slot, day, lesson', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Rács');
    sheet.addRow(['Idősáv', 'Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek']);
    sheet.addRow(['08:00-09:30', 'Matematika I (BA.1.32)', null, 'Fizika (F.09)', null, null]);
    sheet.addRow(['09:45-11:15', null, 'Programozás I (BA.2.11)', null, null, 'Angol (C.1)']);

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'Rács', page: null },
      { type: 'table_header', cells: ['Idősáv', 'Nap', 'Tartalom'], page: null },
      { type: 'table_row', cells: ['08:00-09:30', 'Hétfő', 'Matematika I (BA.1.32)'], page: null },
      { type: 'table_row', cells: ['08:00-09:30', 'Szerda', 'Fizika (F.09)'], page: null },
      { type: 'table_row', cells: ['09:45-11:15', 'Kedd', 'Programozás I (BA.2.11)'], page: null },
      { type: 'table_row', cells: ['09:45-11:15', 'Péntek', 'Angol (C.1)'], page: null }
    ]);
  });

  // Layout of the faculty event calendar (Eseménynaptár): a weekday row, each day over a date and an
  // event column, then one row per teaching week
  it('reads an event calendar as one record per day with an event', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Munka1');
    sheet.addRow([null, null, 'HÉTFŐ', 'HÉTFŐ', 'KEDD', 'KEDD', 'SZERDA', 'SZERDA']);
    sheet.mergeCells('C1:D1');
    sheet.mergeCells('E1:F1');
    sheet.mergeCells('G1:H1');
    sheet.addRow(['0.', 'REGISZTRÁCIÓS HÉT', new Date(Date.UTC(2026, 7, 31)), 'Kérelmek beadási határideje', new Date(Date.UTC(2026, 8, 1)), null, new Date(Date.UTC(2026, 8, 2)), 'Gólyatúra']);
    sheet.addRow(['1.', null, new Date(Date.UTC(2026, 8, 7)), 'Első tanítási nap', new Date(Date.UTC(2026, 8, 8)), null, new Date(Date.UTC(2026, 8, 9)), null]);

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'Munka1', page: null },
      { type: 'table_header', cells: ['Időszak', 'Megnevezés', 'Nap', 'Dátum', 'Tartalom'], page: null },
      { type: 'table_row', cells: ['0.', 'REGISZTRÁCIÓS HÉT', 'Hétfő', '2026-08-31', 'Kérelmek beadási határideje'], page: null },
      { type: 'table_row', cells: ['0.', 'REGISZTRÁCIÓS HÉT', 'Szerda', '2026-09-02', 'Gólyatúra'], page: null },
      { type: 'table_row', cells: ['1.', '', 'Hétfő', '2026-09-07', 'Első tanítási nap'], page: null }
    ]);
  });

  // Layout of the dual training timetables (Vállalati órarend): per week a weekday row with dates,
  // then labelled rows, the week number merged down the block
  it('reads weekly blocks as one record per day with the labelled rows as fields', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('1. félév');
    sheet.addRow(['2026/27 1. félév', null, null, null, null, 'Duális gyakorlati képzés órarendje']);
    sheet.addRow([]);
    for (const [week, first] of [['1.', 7], ['2.', 14]] as const) {
      const start = sheet.rowCount + 1;
      sheet.addRow([week, null, 'hétfő', new Date(Date.UTC(2026, 8, first)), 'kedd', new Date(Date.UTC(2026, 8, first + 1)), 'szerda', new Date(Date.UTC(2026, 8, first + 2))]);
      sheet.addRow([week, 'feladat:', null, week === '1.' ? 'Tájékoztatók' : 'Önálló projekt', null, 'Munkavédelem', null, null]);
      sheet.addRow([week, 'mentor neve:', null, 'Kiss Anna', null, null, null, null]);
      sheet.mergeCells(`A${start}:A${start + 2}`);
    }

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: '1. félév', page: null },
      { type: 'paragraph', text: '2026/27 1. félév Duális gyakorlati képzés órarendje', page: null },
      { type: 'table_header', cells: ['Hét', 'Nap', 'Dátum', 'feladat', 'mentor neve'], page: null },
      { type: 'table_row', cells: ['1.', 'Hétfő', '2026-09-07', 'Tájékoztatók', 'Kiss Anna'], page: null },
      { type: 'table_row', cells: ['1.', 'Kedd', '2026-09-08', 'Munkavédelem', ''], page: null },
      { type: 'table_row', cells: ['2.', 'Hétfő', '2026-09-14', 'Önálló projekt', 'Kiss Anna'], page: null },
      { type: 'table_row', cells: ['2.', 'Kedd', '2026-09-15', 'Munkavédelem', ''], page: null }
    ]);
  });

  // Layout of the model curricula (tantervi tábla): a title, a group heading over the semesters,
  // semester numbers typed into the middle of their sub-columns, and the sub-columns themselves
  it('reads a curriculum with a multi-row header and semester labels spread over their sub-columns', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Tanterv');
    sheet.addRow(['Mérnökinformatikus BSc tantervi táblája, érvényes 2026.09.01-től']);
    sheet.mergeCells('A1:I1');
    sheet.addRow(['Kód', 'Tantárgy', 'Félévek', 'Félévek', 'Félévek', 'Félévek', 'Félévek', 'Félévek', 'Előtanulmány']);
    sheet.mergeCells('C2:H2');
    sheet.addRow(['Kód', 'Tantárgy', null, '1.', null, null, '2.', null, 'Előtanulmány']);
    sheet.addRow(['Kód', 'Tantárgy', 'ea', 'gy', 'kr', 'ea', 'gy', 'kr', 'Előtanulmány']);
    sheet.mergeCells('A2:A4');
    sheet.mergeCells('B2:B4');
    sheet.mergeCells('I2:I4');
    sheet.addRow(['NAIMA1', 'Matematika I', 2, 2, 5, null, null, null, null]);
    sheet.addRow(['NAIMA2', 'Matematika II', null, null, null, 2, 2, 5, 'Matematika I']);

    const parsed = await parseXlsx(await toBytes(workbook));

    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'Tanterv', page: null },
      { type: 'paragraph', text: 'Mérnökinformatikus BSc tantervi táblája, érvényes 2026.09.01-től', page: null },
      { type: 'table_header', cells: ['Kód', 'Tantárgy', 'Félévek 1. ea', 'Félévek 1. gy', 'Félévek 1. kr', 'Félévek 2. ea', 'Félévek 2. gy', 'Félévek 2. kr', 'Előtanulmány'], page: null },
      { type: 'table_row', cells: ['NAIMA1', 'Matematika I', '2', '2', '5', '', '', '', ''], page: null },
      { type: 'table_row', cells: ['NAIMA2', 'Matematika II', '', '', '', '2', '2', '5', 'Matematika I'], page: null }
    ]);
  });

  it('is reached through format detection and parseDocument', async () => {
    const bytes = await timetable();
    expect(detectFormat(bytes)).toBe('xlsx');
    const parsed = await parseDocument(bytes);
    expect(parsed.blocks.filter(b => b.type === 'table_row')).toHaveLength(4);
  });
});
