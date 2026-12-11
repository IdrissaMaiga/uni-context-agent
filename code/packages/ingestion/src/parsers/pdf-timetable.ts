import { piecesText, type Box, type Piece } from './pdf-graphics.ts';
import type { TableGroup } from './pdf-tables.ts';

// Timetable pages drawn as a week grid (the university's published timetables): weekday headings
// across the top, numbered time slots with their times down the left side, and every lesson a drawn
// box placed under its day and over the slots it lasts. Reading such a page as text loses the day
// and the time of every lesson, so it is read by position instead: every box becomes one record
// "day | start | end | contents" (row as record, architecture.md, Section 5.2).

const WEEKDAYS: Record<string, 'hu' | 'en'> = {
  hétfő: 'hu', kedd: 'hu', szerda: 'hu', csütörtök: 'hu', péntek: 'hu', szombat: 'hu', vasárnap: 'hu',
  monday: 'en', tuesday: 'en', wednesday: 'en', thursday: 'en', friday: 'en', saturday: 'en', sunday: 'en'
};
const TIME_RANGE = /^(\d{1,2}[:.]\d{2})\s*[-–]\s*(\d{1,2}[:.]\d{2})$/;
const LABELS = {
  hu: ['Nap', 'Kezdés', 'Vége', 'Tartalom'],
  en: ['Day', 'Start', 'End', 'Content']
};

export interface Timetable {
  table: TableGroup;
  // Baseline of the weekday headings: text above it (the page title) is read as ordinary text
  headingY: number;
}

export function detectTimetable(pieces: Piece[], drawn: Box[], pageNumber: number): Timetable | null {
  const days = weekdayHeadings(pieces);
  if (!days) return null;
  const headingY = days.reduce((sum, p) => sum + p.y, 0) / days.length;
  const slots = pieces
    .filter(p => TIME_RANGE.test(p.text) && p.end < days[0]!.x && p.y < headingY)
    .sort((a, b) => b.y - a.y)
    .map(p => {
      const [, start = '', end = ''] = TIME_RANGE.exec(p.text) ?? [];
      return { start: start.replace('.', ':'), end: end.replace('.', ':'), y: p.y + p.size / 2 };
    });
  if (slots.length < 3) return null;

  // Day columns: halfway between the centres of neighbouring headings
  const centres = days.map(p => (p.x + p.end) / 2);
  const axisRight = Math.max(...pieces.filter(p => TIME_RANGE.test(p.text)).map(p => p.end));
  const lastHalf = centres.length > 1 ? (centres[centres.length - 1]! - centres[centres.length - 2]!) / 2 : 100;
  const bounds = centres.map((c, i) => [
    i === 0 ? axisRight : (centres[i - 1]! + c) / 2,
    i === centres.length - 1 ? c + lastHalf : (c + centres[i + 1]!) / 2
  ] as const);
  const dayOf = (x: number) => bounds.findIndex(([left, right]) => x >= left && x < right);

  const inGrid = (p: Piece) => p.y < headingY - p.size && p.x >= axisRight && dayOf((p.x + p.end) / 2) !== -1;
  const lessonPieces = pieces.filter(inGrid);
  const boxes = drawn.filter(b => b.y1 < headingY && b.x0 >= axisRight - 2 && b.x1 - b.x0 > 10 && b.y1 - b.y0 > 8);

  // Each piece of text belongs to the smallest box around it; text outside every box is grouped
  // with its neighbours in the same day column
  const groups = new Map<Box, Piece[]>();
  const loose: Piece[] = [];
  for (const p of lessonPieces) {
    const cx = (p.x + p.end) / 2;
    const cy = p.y + p.size / 3;
    const box = boxes
      .filter(b => cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1)
      .sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0];
    if (box) groups.set(box, [...(groups.get(box) ?? []), p]);
    else loose.push(p);
  }
  for (const cluster of clusterLoose(loose, dayOf)) {
    groups.set({
      x0: Math.min(...cluster.map(p => p.x)),
      x1: Math.max(...cluster.map(p => p.end)),
      y0: Math.min(...cluster.map(p => p.y)),
      y1: Math.max(...cluster.map(p => p.y + p.size))
    }, cluster);
  }

  const language = WEEKDAYS[days[0]!.text.toLowerCase()]!;
  const records: Array<{ day: number; slot: number; cells: string[] }> = [];
  for (const [box, group] of groups) {
    const day = dayOf((box.x0 + box.x1) / 2);
    if (day === -1) continue;
    let covered = slots.map((s, i) => (s.y >= box.y0 && s.y <= box.y1 ? i : -1)).filter(i => i !== -1);
    if (covered.length === 0) {
      // A box between two slot labels belongs to the nearest slot
      const middle = (box.y0 + box.y1) / 2;
      covered = [slots.reduce((best, s, i) => (Math.abs(s.y - middle) < Math.abs(slots[best]!.y - middle) ? i : best), 0)];
    }
    const text = piecesText(group);
    if (!text) continue;
    const first = covered[0]!;
    const last = covered[covered.length - 1]!;
    records.push({ day, slot: first, cells: [titleCase(days[day]!.text), slots[first]!.start, slots[last]!.end, text] });
  }
  if (records.length === 0) return null;

  records.sort((a, b) => a.day - b.day || a.slot - b.slot);
  return {
    headingY,
    table: { kind: 'table', page: pageNumber, header: LABELS[language], rows: records.map(r => r.cells) }
  };
}

// The weekday headings: at least three weekday names on one line
function weekdayHeadings(pieces: Piece[]): Piece[] | null {
  const named = pieces.filter(p => WEEKDAYS[p.text.toLowerCase()]);
  for (const p of named) {
    const line = named.filter(q => Math.abs(q.y - p.y) <= Math.max(p.size, q.size) * 0.5);
    if (new Set(line.map(q => q.text.toLowerCase())).size >= 3) return line.sort((a, b) => a.x - b.x);
  }
  return null;
}

function clusterLoose(pieces: Piece[], dayOf: (x: number) => number): Piece[][] {
  const clusters: Piece[][] = [];
  const sorted = [...pieces].sort((a, b) => dayOf(a.x) - dayOf(b.x) || b.y - a.y);
  for (const p of sorted) {
    const last = clusters[clusters.length - 1];
    const previous = last?.[last.length - 1];
    if (previous && dayOf(previous.x) === dayOf(p.x) && previous.y - p.y <= Math.max(previous.size, p.size) * 1.8) last!.push(p);
    else clusters.push([p]);
  }
  return clusters;
}

const titleCase = (day: string) => day.charAt(0).toUpperCase() + day.slice(1).toLowerCase();
