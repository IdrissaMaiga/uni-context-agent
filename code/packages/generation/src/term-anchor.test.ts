import { describe, expect, it } from 'vitest';
import { academicTermOf, anchorTerm, termLabel } from './term-anchor.ts';

// The current term appended to the retrieval query of a relative question

describe('term anchor', () => {
  it('finds the term of a date by the university calendar', () => {
    expect(academicTermOf('2026-10-27')).toEqual({ startYear: 2026, semester: 1 });
    expect(academicTermOf('2027-01-20')).toEqual({ startYear: 2026, semester: 1 });
    expect(academicTermOf('2027-03-02')).toEqual({ startYear: 2026, semester: 2 });
    expect(academicTermOf('2027-02-05')).toEqual({ startYear: 2026, semester: 1 });
    expect(academicTermOf('2027-02-08')).toEqual({ startYear: 2026, semester: 2 });
    expect(academicTermOf('2026-08-31')).toEqual({ startYear: 2026, semester: 1 });
    expect(termLabel({ startYear: 2026, semester: 1 }, 'hu')).toBe('2026/2027. tanév I. félév');
    expect(termLabel({ startYear: 2026, semester: 2 }, 'en')).toBe('spring semester 2026/2027');
  });

  it('appends the current term to a question about this semester, in its language', () => {
    expect(anchorTerm('Mikor kezdődik a vizsgaidőszak ebben a félévben?', '2026-10-27', 'hu')).toBe('Mikor kezdődik a vizsgaidőszak ebben a félévben? (2026/2027. tanév I. félév)');
    expect(anchorTerm('When does the exam period start this semester?', '2026-10-27', 'en')).toBe('When does the exam period start this semester? (autumn semester 2026/2027)');
    expect(anchorTerm('What are the deadlines of the current term?', '2027-03-01', 'en')).toBe('What are the deadlines of the current term? (spring semester 2026/2027)');
  });

  it('leaves a question alone that names a year, speaks of no term, or has no date', () => {
    expect(anchorTerm('Mikor kezdődik a 2026/27. tanév őszi félévének vizsgaidőszaka ebben a félévben?', '2026-10-27', 'hu')).toContain('2026/27. tanév őszi');
    expect(anchorTerm('Mikor kezdődik a 2026/27. tanév vizsgaidőszaka?', '2026-10-27', 'hu')).toBe('Mikor kezdődik a 2026/27. tanév vizsgaidőszaka?');
    expect(anchorTerm('How many credits is the thesis?', '2026-10-27', 'en')).toBe('How many credits is the thesis?');
    expect(anchorTerm('What does this term mean in the regulation?', '2026-10-27', 'en')).toBe('What does this term mean in the regulation?');
    expect(anchorTerm('When does the exam period start this semester?', undefined, 'en')).toBe('When does the exam period start this semester?');
  });
});
