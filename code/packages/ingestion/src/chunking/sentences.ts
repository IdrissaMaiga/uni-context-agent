// Sentence boundaries for the structure-aware and semantic chunkers (architecture.md, Section 5.4).
// A boundary follows a full stop, question or exclamation mark (closing quotes or brackets may
// follow) and whitespace, when the next sentence opens with a capital, a digit or an opening quote
// or bracket, and the word before the stop is neither a known abbreviation, an initial nor a short
// ordinal ("45. §", "3. melléklet"). A year ("2026.") can end a sentence and stays a boundary.

const ABBREVIATIONS = new Set([
  // Hungarian
  'pl', 'stb', 'ún', 'ill', 'ti', 'tj', 'vö', 'ld', 'kb', 'cca', 'dr', 'prof', 'ifj', 'id', 'sz', 'szám', 'évf',
  'bek', 'pont', 'u', 'krt', 'tel', 'max', 'min', 'hrsz', 'ea', 'gy', 'lab', 'konz', 'ún',
  // English
  'etc', 'cf', 'vs', 'mr', 'mrs', 'ms', 'no', 'nos', 'vol', 'pp', 'p', 'fig', 'approx', 'dept', 'univ', 'inc',
  'jr', 'sr', 'st', 'ed', 'eds', 'al', 'ca', 'resp'
]);

const BOUNDARY = /[.!?]+["'”’)\]]*\s+/gu;
const OPENER = /^["'„“‘(\[]?[\p{Lu}\d]/u;
const LAST_WORD = /(\S+)$/u;

// The start offset of every sentence of `text`, the first being 0
export function sentenceStarts(text: string): number[] {
  const starts = [0];
  for (const match of text.matchAll(BOUNDARY)) {
    const end = match.index + match[0].length;
    if (end >= text.length) break;
    if (!OPENER.test(text.slice(end, end + 2))) continue;
    const word = LAST_WORD.exec(text.slice(0, match.index))?.[1] ?? '';
    if (isAbbreviation(word)) continue;
    starts.push(end);
  }
  return starts;
}

function isAbbreviation(word: string): boolean {
  const bare = word.replace(/^[("'„“‘]+/u, '').toLowerCase();
  if (ABBREVIATIONS.has(bare)) return true;
  // An initial ("J. Kovács") or a dotted abbreviation ("e.g", "i.e", "a.m")
  if (/^\p{L}$/u.test(bare) || /^(?:\p{L}\.)+\p{L}$/u.test(bare)) return true;
  // A short ordinal: "45. §", "3. Melléklet"
  return /^\d{1,2}$/.test(bare);
}
