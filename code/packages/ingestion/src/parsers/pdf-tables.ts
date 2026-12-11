// Table detection for the PDF parser. pdf.js gives positioned text only, so a table is recognised
// from its layout: consecutive lines whose cells, separated by column-sized gaps, start at the same
// few x positions. Rows are built around the cells of the first column, which in timetables and
// curriculum tables is often centred vertically across several sub-rows; those sub-rows become
// separate records with the first-column value repeated (row as record, architecture.md, Section 5.2).

export interface Segment {
  text: string;
  x: number;
  end: number;
}

export interface TableLine {
  text: string;
  size: number;
  x: number;
  y: number;
  page: number;
  segments: Segment[];
}

export interface TableGroup {
  kind: 'table';
  page: number;
  header: string[] | null;
  rows: string[][];
}

// A gap of at least this many font sizes between two pieces of text on one line separates cells
export const COLUMN_GAP = 0.9;
const MIN_TABULAR_LINES = 2;
const MIN_COLUMNS = 2;
// Two rows side by side are more often a numbered heading or a label and value than a table
const MIN_RECORDS = 3;
// Text columns of a two-column page are not a table: their "cells" are long running text
const MAX_LONG_CELL_SHARE = 0.5;
const LONG_CELL_CHARS = 80;
// A column whose cells average more than this is prose, not table data
const MAX_COLUMN_AVERAGE = 60;
// A bullet or enumerator alone in its cell: "•", "o", "a)", "(2)", "(10)67" (with a footnote mark), "3.", "1.2.", "45. §", "IV."
const MARKER = /^(?:[•▪◦‣●○■□➢►✓·*o\-–—]|\(?[a-z]{1,2}\)|\(?\d{1,3}[a-z]?\)\d{0,3}|[a-z]\.|\d{1,3}\.(?:\d{1,3}\.)*|\d{1,4}\/?[A-Z]?\.\s*§|§\s*\d{1,4}\.?|[IVXLC]{1,6}\.)$/;
// A list set with tab stops ("a)⇥text", "•⇥text") puts markers in one column and running text
// beside them: a marker column next to a column averaging more than this is a list
const LIST_TEXT_AVERAGE = 25;

export function detectTables<L extends TableLine>(lines: L[]): Array<L | TableGroup> {
  const out: Array<L | TableGroup> = [];
  let region: L[] = [];

  const flush = () => {
    if (region.length > 0) out.push(...buildTable(region));
    region = [];
  };

  for (const line of lines) {
    if (region.length === 0) {
      if (line.segments.length >= 2) region.push(line);
      else out.push(line);
      continue;
    }
    if (belongsToRegion(region, line)) {
      region.push(line);
    } else {
      flush();
      if (line.segments.length >= 2) region.push(line);
      else out.push(line);
    }
  }
  flush();
  return out;
}

function belongsToRegion(region: TableLine[], line: TableLine): boolean {
  const first = region[0]!;
  if (line.page !== first.page) return false;
  const ys = region.map(l => l.y);
  const top = Math.max(...ys);
  const bottom = Math.min(...ys);
  const size = Math.max(line.size, first.size);
  // Lines of one table are close together; a centred first-column cell may sit above the previous line
  if (line.y < bottom - size * 3 || line.y > top + size) return false;
  const starts = region.flatMap(l => l.segments.map(s => s.x));
  // A line with several cells continues the table only if two of them start on its columns;
  // otherwise it begins another structure (a list, a label and value block)
  if (line.segments.length >= 2) {
    return line.segments.filter(s => starts.some(x => Math.abs(x - s.x) <= size)).length >= 2;
  }
  // A single piece of text joins only as a wrapped cell: inside the table's height,
  // or aligned with a column other than the first
  const leftmost = Math.min(...starts);
  const aligned = starts.some(x => Math.abs(x - line.x) <= size) && line.x - leftmost > size;
  return (line.y > bottom && line.y < top) || aligned;
}

function buildTable<L extends TableLine>(region: L[]): Array<L | TableGroup> {
  const tabular = region.filter(l => l.segments.length >= 2);
  const segments = region.flatMap(l => l.segments.map(s => ({ ...s, y: l.y, size: l.size })));
  const longShare = segments.filter(s => s.text.length > LONG_CELL_CHARS).length / segments.length;
  const columns = columnStarts(region);

  if (tabular.length < MIN_TABULAR_LINES || columns.length < MIN_COLUMNS || longShare > MAX_LONG_CELL_SHARE) {
    return region;
  }

  const size = region[0]!.size;
  const tol = size;
  const columnOf = (x: number) => {
    let index = 0;
    columns.forEach((start, i) => {
      if (start <= x + tol) index = i;
    });
    return index;
  };

  if (looksLikeListOrProse(columns.map((_, c) => segments.filter(s => columnOf(s.x) === c).map(s => s.text)))) {
    return region;
  }

  // Every row is anchored on a first-column cell; the other cells join the nearest anchor.
  // A first-column cell wrapped over lines ("orvostechni-" / "kai mérnöki MSc") is one anchor.
  const firstColumn = segments.filter(s => columnOf(s.x) === 0).sort((a, b) => b.y - a.y);
  const anchors = firstColumn
    .filter((s, i) => {
      const previous = firstColumn[i - 1];
      const wrapped = previous && previous.y - s.y <= size * 1.6 && (/-$/.test(previous.text) || /^\p{Ll}/u.test(s.text));
      return !wrapped;
    })
    .map(s => s.y);
  const rowYs = anchors.length >= 2 ? dedupeLevels(anchors, size) : dedupeLevels(tabular.map(l => l.y), size);
  const rows = rowYs.map(() => [] as Array<{ column: number; y: number; text: string }>);
  for (const s of segments) {
    let best = 0;
    rowYs.forEach((y, i) => {
      if (Math.abs(y - s.y) < Math.abs(rowYs[best]! - s.y)) best = i;
    });
    rows[best]!.push({ column: columnOf(s.x), y: s.y, text: s.text });
  }

  const records = rows.filter(r => r.length > 0).flatMap(r => expandRow(r, columns.length, size));
  if (records.length < MIN_RECORDS) return region;
  // A contents page set without dot leaders: section numbers, titles and rising page numbers.
  // Dropped, like contents lines with leaders, because it repeats the headings.
  if (isContentsTable(records)) return [];

  const [first, ...rest] = records;
  const isHeader = records.length >= 3 && first!.every(cell => !/^\d+([.,]\d+)?$/.test(cell)) && first!.some(Boolean);
  return [{ kind: 'table', page: region[0]!.page, header: isHeader ? first! : null, rows: isHeader ? rest : records }];
}

function isContentsTable(records: string[][]): boolean {
  const entries = records.map(cells => {
    const filled = cells.filter(Boolean);
    return { page: filled[filled.length - 1] ?? '', rest: filled.slice(0, -1) };
  });
  if (!entries.every(entry => /^\d{1,4}$/.test(entry.page))) return false;
  const rising = entries.every((entry, i) => i === 0 || Number(entry.page) >= Number(entries[i - 1]!.page));
  const numbered = entries.filter(entry => entry.rest.some(cell => /^\d{1,2}(\.\d{1,2})*\.?$/.test(cell))).length;
  return rising && numbered / entries.length >= 0.7;
}

function looksLikeListOrProse(columns: string[][]): boolean {
  const average = (cells: string[]) => (cells.length ? cells.reduce((sum, cell) => sum + cell.length, 0) / cells.length : 0);
  if (columns.some(cells => average(cells) > MAX_COLUMN_AVERAGE)) return true;
  // A table has at least one column of words; markers and numbers alone are references or footnotes
  const hasWords = (cells: string[]) => cells.filter(cell => /\p{L}{3,}/u.test(cell)).length >= cells.length / 2;
  if (!columns.some(cells => cells.length > 0 && hasWords(cells))) return true;
  return columns.some((cells, c) => {
    const isMarkerColumn = cells.length > 0 && cells.filter(cell => MARKER.test(cell)).length / cells.length >= 0.7;
    // Beside a column of text it is a list; as one of only two columns it is a numbered heading or list
    return isMarkerColumn && (columns.length === 2 || columns.slice(c + 1).some(next => average(next) > LIST_TEXT_AVERAGE));
  });
}

// Column starts: x positions where cells begin on at least two lines, or on the line with most cells
function columnStarts(region: TableLine[]): number[] {
  const size = region[0]!.size;
  const widest = region.reduce((a, b) => (b.segments.length > a.segments.length ? b : a));
  const clusters: Array<{ x: number; count: number; inWidest: boolean }> = [];
  for (const line of region) {
    for (const s of line.segments) {
      const cluster = clusters.find(c => Math.abs(c.x - s.x) <= size);
      if (cluster) {
        cluster.count++;
        cluster.inWidest ||= line === widest;
      } else {
        clusters.push({ x: s.x, count: 1, inWidest: line === widest });
      }
    }
  }
  return clusters.filter(c => c.count >= 2 || c.inWidest).map(c => c.x).sort((a, b) => a - b);
}

function dedupeLevels(ys: number[], size: number): number[] {
  const levels: number[] = [];
  for (const y of [...ys].sort((a, b) => b - a)) {
    if (!levels.some(level => Math.abs(level - y) <= size * 0.5)) levels.push(y);
  }
  return levels;
}

// One anchored row becomes one record, or several when two or more columns hold stacked values
// on the same levels ("Szakdolgozat I. / 6. félév" over "Szakdolgozat II. / 7. félév").
// A column with one value repeats it on each record; a cell wrapped over lines is joined.
function expandRow(cells: Array<{ column: number; y: number; text: string }>, width: number, size: number): string[][] {
  const byColumn = Array.from({ length: width }, (_, c) =>
    cells.filter(cell => cell.column === c).sort((a, b) => b.y - a.y));
  const stacked = byColumn.filter(col => col.length >= 2);
  const levels = dedupeLevels(stacked.flatMap(col => col.map(cell => cell.y)), size);
  const shared = (y: number) => stacked.filter(col => col.some(cell => Math.abs(cell.y - y) <= size * 0.5)).length;

  if (stacked.length >= 2 && levels.filter(y => shared(y) >= 2).length >= 2) {
    return levels.map(y => byColumn.map(col => {
      const atLevel = col.find(cell => Math.abs(cell.y - y) <= size * 0.5);
      if (atLevel) return atLevel.text;
      return col.length === 1 ? col[0]!.text : '';
    }));
  }
  return [byColumn.map(col => col.map(cell => cell.text).reduce((acc, text) => joinCellLines(acc, text), ''))];
}

function joinCellLines(previous: string, next: string): string {
  if (!previous) return next;
  if (/\p{L}-$/u.test(previous) && /^\p{Ll}/u.test(next)) return previous.slice(0, -1) + next;
  return `${previous} ${next}`;
}
