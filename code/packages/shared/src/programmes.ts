// The programmes the assistant knows (architecture.md, Sections 6.1 and 8.5). The value is the
// exact programme name the documents of the corpus carry (Document.programmes, copied to every
// chunk), because the retrieval filter compares it exactly: any other value would hide every
// curriculum and subject sheet.
//
// The student types the programme and the specialisation as free text (student's decision, Mon 19
// October 2026); the forms suggest these values. The typed text is kept as written, and
// matchProgramme() maps it to a known programme when it names one: letter case, accents,
// punctuation and spacing do not count, and the value, the English label and a few aliases all
// match. Only a resolved value reaches the retrieval filter; text that resolves to nothing applies
// no programme filter at all, so that no answer is hidden from the student.
//
// The specialisations are those of the F model curriculum (S05, tanterv-minf-bsc-nappali-f.pdf,
// sheet of the specialisations); the value is the Hungarian name as the curriculum writes it. A
// student chooses one after the comprehensive professional exam, so "not chosen yet" (null) is a
// valid answer.

export interface Specialisation {
  value: string;
  label: string;
}

export interface Programme {
  value: string;
  label: string;
  // Other names a student may type for it, matched like the value and the label
  aliases: readonly string[];
  specialisations: readonly Specialisation[];
}

export const PROGRAMMES: readonly Programme[] = [
  {
    value: 'Mérnökinformatikus BSc (nappali, F tanterv)',
    label: 'Computer Science Engineering BSc, full time, curriculum F',
    aliases: [
      'Mérnökinformatikus',
      'Mérnökinformatikus BSc',
      'Mérnökinformatikus BSc nappali',
      'Mérnök informatikus',
      'Mérnökinfó',
      'Mérnökinfo BSc',
      'Computer Science Engineering',
      'Computer Science Engineering BSc',
      'Computer Science Engineer',
      'CSE',
      'CSE BSc',
      'BSc in Computer Science Engineering'
    ],
    specialisations: [
      { value: 'Szoftvertervezés és -fejlesztés', label: 'Software design and development (Szoftvertervezés és -fejlesztés)' },
      { value: 'Mesterséges intelligencia', label: 'Artificial intelligence (Mesterséges intelligencia)' },
      { value: 'Big Data és üzleti intelligencia', label: 'Big data and business intelligence (Big Data és üzleti intelligencia)' },
      {
        value: 'Felhő szolgáltatási technológiák és IT biztonság',
        label: 'Cloud service technologies and IT security (Felhő szolgáltatási technológiák és IT biztonság)'
      },
      { value: 'IoT, beágyazott rendszerek és robotika', label: 'IoT, embedded systems and robotics (IoT, beágyazott rendszerek és robotika)' },
      { value: 'Intelligens üzleti és vállalati rendszerek', label: 'Intelligent business and enterprise systems (Intelligens üzleti és vállalati rendszerek)' }
    ]
  }
];

export function findProgramme(value: string | null | undefined): Programme | null {
  return PROGRAMMES.find(programme => programme.value === value) ?? null;
}

export function isKnownProgramme(value: string | null | undefined): value is string {
  return findProgramme(value) !== null;
}

// True when the specialisation belongs to the programme; null ("not chosen yet") always does
export function specialisationAllowed(programme: string | null | undefined, specialisation: string | null): boolean {
  if (specialisation === null) return true;
  return findProgramme(programme)?.specialisations.some(item => item.value === specialisation) ?? false;
}

// The form of a name that matching compares: lower case, without accents, punctuation or extra
// spaces ("Mérnökinformatikus  BSc (nappali)" and "mernokinformatikus bsc nappali" are one)
export function matchKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// The known programme the typed text names, or null
export function matchProgramme(text: string | null | undefined): Programme | null {
  if (!text) return null;
  const key = matchKey(text);
  if (key === '') return null;
  return PROGRAMMES.find(programme => [programme.value, programme.label, ...programme.aliases].some(name => matchKey(name) === key)) ?? null;
}

// The English part of a specialisation label, "Artificial intelligence" of
// "Artificial intelligence (Mesterséges intelligencia)"
const englishPart = (label: string) => label.replace(/\s*\([^)]*\)\s*$/u, '');

// The known specialisation the typed text names, within the programme when it is known and among
// every programme's otherwise; null when it names none
export function matchSpecialisation(text: string | null | undefined, programme?: Programme | null): Specialisation | null {
  if (!text) return null;
  const key = matchKey(text);
  if (key === '') return null;
  const candidates = programme ? programme.specialisations : PROGRAMMES.flatMap(item => item.specialisations);
  return candidates.find(item => [item.value, item.label, englishPart(item.label)].some(name => matchKey(name) === key)) ?? null;
}
