import type { Question } from '../questions.ts';

// Two short document versions of the block dump and the SQ3 pair of docs/question-set.md

export const DOC_HU = 'a'.repeat(64);
export const DOC_EN = 'b'.repeat(64);

// A block dump of two short document versions, in the format of packages/ingestion/src/dump.ts
export const DUMP = [
  { document: 'hkr-hu.pdf', sha256: DOC_HU, block: 1, type: 'heading', page: 83, ocr: false, text: '48. §' },
  {
    document: 'hkr-hu.pdf',
    sha256: DOC_HU,
    block: 2,
    type: 'paragraph',
    page: 83,
    ocr: false,
    text: 'A hallgató az adott vizsgaidőszakban egy tantárgyból maximum két alkalommal kísérelheti meg a vizsga letételét. Ez a második mondat.'
  },
  { document: 'hkr-en.pdf', sha256: DOC_EN, block: 1, type: 'paragraph', page: 50, ocr: false, text: 'A student can attempt to take an exam a maximum of two times per subject during the same exam period.' }
]
  .map(record => JSON.stringify(record))
  .join('\n');

export function question(overrides: Partial<Question> = {}): Question {
  return {
    id: 'SQ3-hu',
    set: 'answerable',
    pairId: 'SQ3',
    language: 'hu',
    kind: 'requirements',
    question: 'Hányszor próbálkozhatok egy tárgy vizsgájával ugyanabban a vizsgaidőszakban?',
    groups: [
      { units: [{ document: DOC_HU, block: 2, text: 'A hallgató az adott vizsgaidőszakban egy tantárgyból maximum két alkalommal kísérelheti meg a vizsga letételét.' }] },
      { units: [{ document: DOC_EN, block: 1, text: 'A student can attempt to take an exam a maximum of two times per subject during the same exam period.' }] }
    ],
    expectedAnswer: 'At most twice in one exam period.',
    ...overrides
  };
}
