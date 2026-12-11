import type { Block } from '@rag/shared';

// Curriculum tables as records (architecture.md, Section 5.2). A curriculum table of the faculty
// has a two-level header: fixed columns (Kód, Tantárgyak, Tantárgyfelelős, heti óra, kredit), then
// one group of five cells per semester (ea, tgy, l, k, kr: lecture, practice and laboratory hours,
// the requirement and the credits) under a semester number set over the centre of its group, then
// the prerequisites. Read as a plain row, a subject is a long run of mostly empty cells whose
// numbers say nothing on their own. This step rewrites each subject row of such a table as one
// self-describing record, with the column names attached to the values:
//
//   21. NSXAA1HBNF Algoritmusok és adatszerkezetek* | Tantárgyfelelős: ... | heti óra: 5 | kredit: 5 |
//   3. félév: ea 3, tgy 0, l 2, k v, kr 5 | Előtanulmány: 18. NSXSFAHBNF
//
// It works on the blocks of a parsed document, so the PDF and XLSX paths share it. Detection is
// narrow on purpose: the header must name Kód, Tantárgyak, a credit column and the semesters
// (Félévek or Félév(ek)), because the tables that the PDF parser reads out of justified regulation
// text must keep their rows. A row is rewritten only when every one of its non-empty cells is
// accounted for (a subject code in the Kód column, at least one complete semester group placed
// under a semester number, and prerequisites after the last group); any other row, header rows,
// group titles and totals included, keeps its cells unchanged.

const SUBJECT_CODE = /^[A-Z][A-Z0-9]{7,11}$/u;
const ROW_NUMBER = /^\d{1,3}\.$/u;
const COUNT = /^\d{1,3}$/u;
const REQUIREMENT = /^\p{Ll}{1,2}$/u;
// A semester number in a header cell: "3." on its own (PDF) or after the merged title ("Félévek 3.", XLSX)
const SEMESTER_LABEL = /(?:^|\s)(\d{1,2})\.$/u;
const SEMESTER_TITLE = /^Félév/u;
const PREREQUISITE_TITLE = /^Előtanulmány/u;
const PARTS = ['ea', 'tgy', 'l', 'k', 'kr'] as const;
// A semester group is placed under the semester number nearest to its centre cell, at most this far
const MAX_LABEL_DISTANCE = 2;

interface Layout {
  width: number;
  // Label of each fixed column before the semesters, one entry per column index
  fixedLabels: string[];
  // Index of the last column that leads the record without a label (row number, Kód, Tantárgyak)
  leadEnd: number;
  semesterStart: number;
  semesters: { column: number; number: string }[];
  prerequisiteLabel: string | null;
}

const clean = (cell: string | undefined) => (cell ?? '').trim();

export function isCurriculumHeader(cells: readonly string[]): boolean {
  const values = cells.map(clean);
  return values.includes('Kód') && values.includes('Tantárgyak') && values.includes('kredit') && values.some(value => SEMESTER_TITLE.test(value));
}

// A row that continues the header: a second header line, or the line of ea, tgy, l, k, kr
function isHeaderRow(cells: readonly string[]): boolean {
  const values = cells.map(clean);
  return values.includes('Kód') || values.includes('Tantárgyak') || (values.includes('ea') && values.includes('kr'));
}

function layoutOf(header: readonly string[], subHeaders: readonly (readonly string[])[]): Layout | null {
  const rows = [header, ...subHeaders];
  const width = header.length;
  if (subHeaders.some(row => row.length !== width)) return null;
  const semesterStart = header.findIndex(cell => SEMESTER_TITLE.test(clean(cell)));
  if (semesterStart < 0) return null;

  const fixedLabels: string[] = [];
  for (let column = 0; column < semesterStart; column++) {
    const parts: string[] = [];
    for (const row of rows) {
      const part = clean(row[column]);
      if (part && !parts.includes(part)) parts.push(part);
    }
    fixedLabels.push(parts.join(' '));
  }
  const code = fixedLabels.indexOf('Kód');
  const name = fixedLabels.indexOf('Tantárgyak');
  if (code < 0 || name < 0) return null;

  const semesters: Layout['semesters'] = [];
  for (const row of rows) {
    for (let column = semesterStart; column < width; column++) {
      const match = SEMESTER_LABEL.exec(clean(row[column]));
      if (match && !semesters.some(known => known.number === match[1])) semesters.push({ column, number: match[1]! });
    }
  }
  if (semesters.length === 0) return null;

  const prerequisiteLabel = rows.flatMap(row => row.map(clean)).find(cell => PREREQUISITE_TITLE.test(cell)) ?? null;
  return { width, fixedLabels, leadEnd: Math.max(code, name), semesterStart, semesters, prerequisiteLabel };
}

const isGroup = (cells: readonly string[], start: number) =>
  start + PARTS.length <= cells.length &&
  COUNT.test(cells[start]!) && COUNT.test(cells[start + 1]!) && COUNT.test(cells[start + 2]!) &&
  REQUIREMENT.test(cells[start + 3]!) && COUNT.test(cells[start + 4]!);

// The record of one subject row, or null when the row is not a subject row of the layout
function curriculumRecord(row: readonly string[], layout: Layout): string[] | null {
  if (row.length !== layout.width) return null;
  const cells = row.map(clean);
  const codeColumn = layout.fixedLabels.indexOf('Kód');
  if (!SUBJECT_CODE.test(cells[codeColumn]!)) return null;

  const lead = cells.slice(0, layout.leadEnd + 1).filter(Boolean).join(' ');
  const fields: string[] = [lead];
  for (let column = layout.leadEnd + 1; column < layout.semesterStart; column++) {
    const value = cells[column]!;
    if (!value) continue;
    const label = layout.fixedLabels[column];
    fields.push(label ? `${label}: ${value}` : value);
  }

  const groups: { semester: string; values: string[] }[] = [];
  const rest: string[] = [];
  let lastGroupEnd = -1;
  for (let column = layout.semesterStart; column < cells.length; ) {
    if (isGroup(cells, column)) {
      const centre = column + 2;
      const nearest = layout.semesters.reduce((best, semester) => (Math.abs(semester.column - centre) < Math.abs(best.column - centre) ? semester : best));
      if (Math.abs(nearest.column - centre) > MAX_LABEL_DISTANCE) return null;
      if (groups.some(group => group.semester === nearest.number)) return null;
      // Prerequisites come after the semesters, never between two groups
      if (rest.length > 0) return null;
      groups.push({ semester: nearest.number, values: cells.slice(column, column + PARTS.length) });
      column += PARTS.length;
      lastGroupEnd = column;
      continue;
    }
    const value = cells[column]!;
    if (value) {
      if (column < lastGroupEnd || !(ROW_NUMBER.test(value) || SUBJECT_CODE.test(value))) return null;
      rest.push(value);
    }
    column++;
  }
  if (groups.length === 0) return null;
  if (rest.length > 0 && layout.prerequisiteLabel === null) return null;

  for (const group of groups) {
    fields.push(`${group.semester}. félév: ${PARTS.map((part, i) => `${part} ${group.values[i]}`).join(', ')}`);
  }
  if (rest.length > 0) {
    // "18. NSXSFAHBNF", several prerequisites separated by commas
    const pairs: string[] = [];
    for (const value of rest) {
      if (ROW_NUMBER.test(value) || pairs.length === 0) pairs.push(value);
      else pairs[pairs.length - 1] = `${pairs[pairs.length - 1]} ${value}`;
    }
    fields.push(`${layout.prerequisiteLabel}: ${pairs.join(', ')}`);
  }
  return fields;
}

const sameCells = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((cell, i) => clean(cell) === clean(b[i]));

// Rewrites the subject rows of every curriculum table in the blocks; other blocks are returned as they are.
// A table whose header is exactly a sub-header row of the preceding curriculum table (the XLSX parser
// takes the line of ea, tgy, l, k, kr as the header when the title lines above it are not cells) is a
// continuation of that table and is read with its layout.
export function curriculumRecords(blocks: readonly Block[]): Block[] {
  const out: Block[] = [...blocks];
  let previous: { layout: Layout; subHeaders: string[][] } | null = null;
  for (let i = 0; i < out.length; i++) {
    const header = out[i]!;
    if (header.type !== 'table_header') continue;

    let j = i + 1;
    let layout: Layout | null;
    if (isCurriculumHeader(header.cells)) {
      const subHeaders: string[][] = [];
      while (j < out.length) {
        const block = out[j]!;
        if (block.type !== 'table_row' || !isHeaderRow(block.cells)) break;
        subHeaders.push(block.cells);
        j++;
      }
      layout = layoutOf(header.cells, subHeaders);
      previous = layout ? { layout, subHeaders } : null;
    } else if (previous && previous.subHeaders.some(row => sameCells(row, header.cells))) {
      layout = previous.layout;
    } else {
      continue;
    }
    if (!layout) continue;

    for (; j < out.length; j++) {
      const block = out[j]!;
      if (block.type !== 'table_row') break;
      const record = curriculumRecord(block.cells, layout);
      if (record) out[j] = { ...block, cells: record };
    }
    i = j - 1;
  }
  return out;
}
