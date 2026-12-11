import ExcelJS from 'exceljs';
import { tidyText, type Block, type ParsedDocument } from '@rag/shared';

// XLSX reader (architecture.md, Section 5.2), row as record: every data row becomes one table_row
// with all of its columns, so a chunk never holds a fragment of a row, and every table's header row
// is emitted as a table_header that the chunker repeats in each table chunk.
//
// Layouts handled, because published timetables and curricula use all of them:
// - several tables in one sheet, separated by empty rows, each with its own title rows (a year
//   group, a semester) that become paragraphs above the table;
// - a two-row header, where a heading merged across columns ("Időpont") sits over sub-headings
//   ("Kezdés", "Vége"); the two are combined into one header row;
// - a grid timetable, with weekdays across the top and time slots down the side; every filled
//   cell becomes its own record (time slot, day, lesson), so each lesson is a complete row;
// - merged cells, which give their value to every cell they cover, so a day merged down a
//   list timetable is repeated on each of its lessons.

const HEADER_SEARCH_ROWS = 15;
// Curricula stack up to four header rows: a group heading, a heading, the semesters and their sub-columns
const MAX_HEADER_ROWS = 4;

const WEEKDAYS = new Map<string, 'hu' | 'en'>([
  ...['hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat', 'vasárnap'].map(day => [day, 'hu'] as const),
  ...['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(day => [day, 'en'] as const)
]);

export async function parseXlsx(bytes: Uint8Array): Promise<ParsedDocument> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);

  const blocks: Block[] = [];
  const warnings: string[] = [];

  const title = tidyText(workbook.title ?? '');
  if (title) blocks.push({ type: 'heading', level: 1, text: title, page: null });

  for (const sheet of workbook.worksheets) {
    if (sheet.state !== 'visible') {
      warnings.push(`xlsx: hidden sheet "${sheet.name}" skipped`);
      continue;
    }

    const rows = readRows(sheet);
    if (rows.length === 0) continue;

    blocks.push({ type: 'heading', level: 2, text: tidyText(sheet.name) || 'Sheet', page: null });
    for (const group of splitAtEmptyRows(rows)) blocks.push(...readTable(group));
  }

  return { blocks, pageCount: null, ocrPages: [], warnings };
}

interface Row {
  // Row number in the sheet, to find the empty rows between tables
  number: number;
  cells: string[];
  // Whether each non-empty cell holds text rather than a number, date or boolean
  allText: boolean;
}

function readRows(sheet: ExcelJS.Worksheet): Row[] {
  const rows: Row[] = [];
  sheet.eachRow({ includeEmpty: false }, row => {
    if (row.hidden) return;
    const cells: string[] = [];
    let allText = true;
    for (let col = 1; col <= sheet.columnCount; col++) {
      const cell = row.getCell(col);
      const value = cell.value;
      const text = cellText(value);
      cells[col - 1] = text;
      if (text && !isTextValue(value)) allText = false;
    }
    // Trailing empty columns are dropped; inner empty cells keep their position
    while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
    if (cells.some(Boolean)) rows.push({ number: row.number, cells, allText });
  });
  return rows;
}

function splitAtEmptyRows(rows: Row[]): Row[][] {
  const groups: Row[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && row.number === last[last.length - 1]!.number + 1) last.push(row);
    else groups.push([row]);
  }
  return groups;
}

// One group of consecutive rows: title rows, then a header, then data rows
function readTable(rows: Row[]): Block[] {
  const dayRows = rows.map((row, i) => (weekdaySpans(row.cells).length >= 3 ? i : -1)).filter(i => i !== -1);
  if (dayRows.length > 0) return readDayGrid(rows, dayRows);

  const blocks: Block[] = [];
  const found = findHeader(rows);

  if (!found) {
    // No header: a line of text with one or two values is a title or a note ("2026/27/1. félév",
    // "Duális gyakorlati képzés órarendje"); anything else is a table without a header
    const width = Math.max(...rows.map(row => row.cells.length));
    for (const row of rows) {
      const values = distinct(row.cells);
      if (values.length <= 2 && row.allText) blocks.push({ type: 'paragraph', text: tidyText(values.join(' ')), page: null });
      else blocks.push({ type: 'table_row', cells: padTo(row.cells, width), page: null });
    }
    return blocks;
  }

  blocks.push(...titleParagraphs(rows.slice(0, found.start)));
  const width = Math.max(...rows.slice(found.start).map(row => row.cells.length));
  blocks.push({ type: 'table_header', cells: padTo(found.header, width), page: null });
  for (const row of rows.slice(found.end + 1)) blocks.push({ type: 'table_row', cells: padTo(row.cells, width), page: null });
  return blocks;
}

const titleParagraphs = (rows: Row[]): Block[] =>
  rows.map(row => tidyText(distinct(row.cells).join(' '))).filter(Boolean).map(text => ({ type: 'paragraph' as const, text, page: null }));

// The header is the first row, among the first rows of the group, that holds only text, has at least
// two distinct values and fills at least half of the widest row's columns, and is followed by data.
// Distinct, because a title merged across the columns repeats its text in every covered cell.
// It grows to a multi-row header in two cases: a row of merged group headings
// right above it ("Szemeszterek" over the semesters), and rows of sub-headings below it (at most four rows in all), recognised
// by merged cells in the row above ("1. (ősz)" over "ea tgy l k kr") or by a value repeated from it
// in the same column (a heading merged down, such as "Kód").
function findHeader(rows: Row[]): { start: number; end: number; header: string[] } | null {
  const width = Math.max(...rows.map(row => row.cells.length));
  const limit = Math.min(rows.length - 1, HEADER_SEARCH_ROWS);
  let first = -1;
  for (let i = 0; i < limit; i++) {
    const row = rows[i]!;
    if (row.allText && distinct(row.cells).length >= 2 && row.cells.filter(Boolean).length >= width / 2) {
      first = i;
      break;
    }
  }
  if (first === -1) return null;

  let start = first;
  let end = first;
  const above = rows[first - 1];
  // A group heading leaves some columns empty; a title merged across the whole width is not one
  if (above && above.allText && hasHorizontalMerge(above.cells) && above.cells.filter(Boolean).length < width * 0.9) {
    start = first - 1;
  }
  while (end - start < MAX_HEADER_ROWS - 1) {
    const next = rows[end + 1];
    if (!next || !next.allText || !rows[end + 2]) break;
    const current = rows[end]!.cells;
    const repeatsAbove = next.cells.some((cell, c) => cell !== '' && cell === current[c]);
    if (!hasHorizontalMerge(current) && !repeatsAbove) break;
    end++;
  }

  const levels = rows.slice(start, end + 1).map(row => [...row.cells]);
  spreadGroupLabels(levels);
  const columns = Math.max(...levels.map(cells => cells.length));
  const header = Array.from({ length: columns }, (_, c) => distinct(levels.map(cells => cells[c] ?? '')).join(' '));
  return { start, end, header };
}

// A label typed into one cell of a group of sub-columns, without merging ("1." over the middle of
// "ea tgy l k kr"), belongs to the whole group. Groups are the cycles of the bottom header row:
// a cycle starts wherever the first sub-heading of its run of sub-headings appears again.
function spreadGroupLabels(levels: string[][]): void {
  const bottom = levels[levels.length - 1]!;
  for (const level of levels.slice(0, -1)) {
    const lone = level.map((cell, c) => (cell !== '' && !level[c - 1] && !level[c + 1] && bottom[c] ? c : -1)).filter(c => c !== -1);
    for (const c of lone) {
      let runStart = c;
      while (runStart > 0 && bottom[runStart - 1]) runStart--;
      let runEnd = c;
      while (runEnd + 1 < bottom.length && bottom[runEnd + 1]) runEnd++;
      const run = bottom.slice(runStart, runEnd + 1);
      // The first sub-heading that occurs again in the run; single headings such as "Kód" are not cycles
      const cycleHead = run.find((value, i) => run.indexOf(value, i + 1) !== -1);
      if (!cycleHead) continue;
      let left = c;
      while (left > runStart && bottom[left] !== cycleHead) left--;
      let right = c + 1;
      while (right < bottom.length && bottom[right] && bottom[right] !== cycleHead) right++;
      if (bottom[left] !== cycleHead || right - left < 2) continue;
      for (let k = left; k < right; k++) if (!level[k]) level[k] = level[c]!;
    }
  }
}

// A value repeated in neighbouring cells comes from a merged cell
const hasHorizontalMerge = (cells: string[]) => cells.some((cell, i) => cell !== '' && cell === cells[i + 1]);

interface DaySpan {
  day: string;
  start: number;
  end: number;
  language: 'hu' | 'en';
}

// The weekday headings of a row, each with the columns it covers up to the next weekday.
// A weekday merged over two columns (a date column and a content column) is one span.
function weekdaySpans(cells: string[]): DaySpan[] {
  const spans: DaySpan[] = [];
  cells.forEach((cell, c) => {
    const key = cell.toLowerCase();
    const language = WEEKDAYS.get(key);
    if (!language) return;
    if (spans.length > 0 && spans[spans.length - 1]!.day.toLowerCase() === key && cells[c - 1] === cell) return;
    if (spans.length > 0) spans[spans.length - 1]!.end = c - 1;
    spans.push({ day: key.charAt(0).toUpperCase() + key.slice(1), start: c, end: c, language });
  });
  return spans;
}

const DAY_LABELS = {
  hu: { period: 'Időszak', note: 'Megnevezés', day: 'Nap', date: 'Dátum', content: 'Tartalom', week: 'Hét' },
  en: { period: 'Period', note: 'Label', day: 'Day', date: 'Date', content: 'Content', week: 'Week' }
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/;

// A day grid has a row of weekday headings. Two layouts occur:
// - one heading row over one row per period (a time slot, a teaching week): every filled day of every
//   period is one record, such as "3. hét | Kedd | 2026-09-22 | Garai Géza Szabadegyetem";
// - a heading row repeated for every week, each followed by labelled rows ("feladat:", "mentor neve:"):
//   every day of every week is one record with those labels as fields.
function readDayGrid(rows: Row[], dayRows: number[]): Block[] {
  const blocks = titleParagraphs(rows.slice(0, dayRows[0]));
  const width = Math.max(...rows.map(row => row.cells.length));
  const headingRow = padTo(rows[dayRows[0]!]!.cells, width);
  const spans = weekdaySpans(headingRow);
  spans[spans.length - 1]!.end = width - 1;
  const labels = DAY_LABELS[spans[0]!.language];
  const leading = headingRow.slice(0, spans[0]!.start);
  const spanCells = (cells: string[], span: DaySpan) => cells.slice(span.start, span.end + 1);

  if (dayRows.length === 1) {
    const data = rows.slice(dayRows[0]! + 1).map(row => padTo(row.cells, width));
    const valueCount = Math.max(...spans.map(span => span.end - span.start + 1));
    // A position is the date column when most of its filled cells are dates
    const valueNames = Array.from({ length: valueCount }, (_, k) => {
      const values = data.flatMap(cells => spans.map(span => cells[span.start + k] ?? '')).filter(Boolean);
      return values.length > 0 && values.filter(v => ISO_DATE.test(v)).length / values.length > 0.5 ? labels.date : labels.content;
    });
    const leadNames = leading.map((cell, i) => cell || (i === 0 ? labels.period : labels.note));
    blocks.push({ type: 'table_header', cells: [...leadNames, labels.day, ...valueNames], page: null });
    for (const cells of data) {
      for (const span of spans) {
        const values = padTo(spanCells(cells, span), valueCount);
        // A day with nothing but its date carries no information
        if (!values.some((value, k) => value && valueNames[k] !== labels.date)) continue;
        blocks.push({ type: 'table_row', cells: [...cells.slice(0, leading.length), span.day, ...values], page: null });
      }
    }
    return blocks;
  }

  let fieldNames: string[] | null = null;
  dayRows.forEach((dayRow, k) => {
    const heading = padTo(rows[dayRow]!.cells, width);
    const blockLabel = distinct(heading.slice(0, spans[0]!.start));
    const fieldRows = rows.slice(dayRow + 1, dayRows[k + 1] ?? rows.length).map(row => padTo(row.cells, width));
    const names = fieldRows.map(cells => {
      const label = distinct(cells.slice(0, spans[0]!.start)).filter(value => !blockLabel.includes(value)).join(' ');
      return label.replace(/:$/, '') || labels.content;
    });
    if (!fieldNames) {
      fieldNames = names;
      blocks.push({ type: 'table_header', cells: [labels.week, labels.day, labels.date, ...names], page: null });
    }
    for (const span of weekdaySpans(heading).map((s, i, all) => ({ ...s, end: all[i + 1] ? all[i + 1]!.start - 1 : width - 1 }))) {
      const date = distinct(spanCells(heading, span)).filter(value => value.toLowerCase() !== span.day.toLowerCase()).join(' ');
      const values = fieldRows.map(cells => distinct(spanCells(cells, span)).join(' '));
      if (!values.some(Boolean)) continue;
      blocks.push({ type: 'table_row', cells: [blockLabel.join(' '), span.day, date, ...values], page: null });
    }
  });
  return blocks;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value);
  if (typeof value === 'number') return String(Number(value.toPrecision(15)));
  if (typeof value === 'string' || typeof value === 'boolean') return tidyText(String(value));
  if (typeof value === 'object') {
    if ('richText' in value) return tidyText(value.richText.map(part => part.text).join(''));
    if ('formula' in value || 'sharedFormula' in value) return cellText((value as { result?: ExcelJS.CellValue }).result ?? null);
    if ('hyperlink' in value) return tidyText(String(value.text ?? ''));
    if ('error' in value) return '';
  }
  return tidyText(String(value));
}

function isTextValue(value: ExcelJS.CellValue): boolean {
  if (typeof value === 'string') return true;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    if ('richText' in value || 'hyperlink' in value) return true;
    if ('formula' in value || 'sharedFormula' in value) return typeof (value as { result?: unknown }).result === 'string';
  }
  return false;
}

// Excel stores times as fractions of a day on 1899-12-30; exceljs returns them as UTC dates
function formatDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  if (date.getUTCFullYear() <= 1900) return time;
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  return time === '00:00' ? day : `${day} ${time}`;
}

const padTo = (cells: string[], width: number) =>
  Array.from({ length: Math.max(width, cells.length) }, (_, i) => cells[i] ?? '');

// The distinct non-empty values of a row, in order: a title merged across columns repeats in every covered cell
const distinct = (cells: string[]) => cells.filter((cell, i) => cell && cells.indexOf(cell) === i);
