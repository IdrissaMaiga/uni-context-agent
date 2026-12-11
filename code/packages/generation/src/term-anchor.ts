import type { Language } from '@rag/shared';

// The term of a relative question (architecture.md, Section 6.1). "This semester" names no term, so a
// search for it ranks the general rules above the calendar of the current term, whose text says
// "2026/2027. tanév I. félév". A question that speaks of the current term or year and names no
// school year gets the current term appended to its retrieval query, in the question's language;
// the model still reads the question as it was asked, with today's date in its prompt.

const RELATIVE = [
  /\bebben a (?:fél[ée]vben|tan[ée]vben)\b/iu,
  /\b(?:ez|e) a fél[ée]v\b/iu,
  /\b(?:a )?(?:mostani|jelenlegi|aktuális|idei) (?:fél[ée]v|tan[ée]v)/iu,
  /\bidén\b/iu,
  /\bthis (?:semester|academic year|school year|year)\b/iu,
  /\b(?:the )?current (?:semester|term|academic year|school year)\b/iu
];

// A school year or a calendar year already named: 2026/27, 2026/2027, 2026-27, or a bare year
const NAMED_YEAR = /\b20\d{2}\s*[/-]\s*(?:20)?\d{2}\b|\b20\d{2}\b/u;

export interface AcademicTerm {
  // The first calendar year of the school year: 2026 for 2026/2027
  startYear: number;
  // 1: the autumn semester (August to the first week of February), 2: the spring semester (from the
  // second week of February to July)
  semester: 1 | 2;
}

// The term a date falls in, by the university's calendar: the autumn semester's study and exam
// periods run from late August to the first week of February, the spring semester's from the
// second week of February to July
export function academicTermOf(isoDate: string): AcademicTerm {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  if (month >= 8) return { startYear: year, semester: 1 };
  if (month === 1 || (month === 2 && day <= 7)) return { startYear: year - 1, semester: 1 };
  return { startYear: year - 1, semester: 2 };
}

export function termLabel(term: AcademicTerm, language: Language): string {
  const years = `${term.startYear}/${term.startYear + 1}`;
  if (language === 'hu') return `${years}. tanév ${term.semester === 1 ? 'I. félév' : 'II. félév'}`;
  return `${term.semester === 1 ? 'autumn' : 'spring'} semester ${years}`;
}

// The retrieval query of a question: unchanged unless it speaks of the current term without naming one
export function anchorTerm(query: string, isoDate: string | undefined, language: Language): string {
  if (!isoDate || NAMED_YEAR.test(query) || !RELATIVE.some(pattern => pattern.test(query))) return query;
  return `${query} (${termLabel(academicTermOf(isoDate), language)})`;
}
