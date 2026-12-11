import { normaliseText } from '@rag/shared';
import { parseQuestionSet, QuestionKindSchema, type MarkedUnit, type Question, type QuestionKind } from './questions.ts';
import type { SnapshotDocument } from './snapshot-texts.ts';

// The conversion of the question drafts into the JSON Lines file the evaluation reads
// (docs/question-drafts.md, docs/question-set.md, docs/questions/README.md). The pilot questions
// SQ1 to SQ5 and RC1 to RC4 are taken from their checked encoding in the pilot file, under their
// pilot ids, and their texts are compared with docs/question-set.md; the pairs P06 to P30 and the
// refusal questions R05 to R20 are read from the records of the drafts. A document of the drafts
// (S01 to S14, SUB:<code>-<language>) is resolved to the SHA-256 of its version through the table of
// the drafts and the names in the block dumps, and the 12-character prefix of the table is checked
// against it. The split stays unset: the split script draws it at the freeze. Every departure is
// listed as a problem; nothing is guessed.

export interface DraftDocument {
  name: string;
  prefix: string;
}

const KIND_NAMES: Readonly<Record<string, QuestionKind>> = {
  courses: 'courses',
  requirements: 'requirements',
  deadlines: 'deadlines',
  'administrative processes': 'administrative_processes'
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Fri 16 Oct 2026" as 2026-10-16; null when the text holds no such date
export function draftDate(text: string): string | null {
  const match = /(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* (\d{4})/u.exec(text);
  if (!match) return null;
  return `${match[3]}-${String(MONTHS.indexOf(match[2]!) + 1).padStart(2, '0')}-${match[1]!.padStart(2, '0')}`;
}

// The table of section 3 of the drafts: document id, name in the dump, first 12 characters of the version
export function parseDocumentTable(markdown: string): Map<string, DraftDocument> {
  const table = new Map<string, DraftDocument>();
  for (const line of markdown.split(/\r?\n/u)) {
    const match = /^\| (S\d+|SUB:[^|\s]+) \| ([^|]+?) \| ([0-9a-f]{12}) \|$/u.exec(line.trim());
    if (match) table.set(match[1]!, { name: match[2]!, prefix: match[3]! });
  }
  return table;
}

// Resolves a document id of the drafts to the SHA-256 of its version in the dumps, or gives the reason
export function documentResolver(table: ReadonlyMap<string, DraftDocument>, documents: ReadonlyMap<string, SnapshotDocument> | null): (id: string) => string | { problem: string } {
  const byName = new Map<string, string[]>();
  for (const [sha, document] of documents ?? []) byName.set(document.name, [...(byName.get(document.name) ?? []), sha]);
  return id => {
    if (!documents) return { problem: `${id} cannot be resolved: the snapshot dumps are not on this machine` };
    const entry = table.get(id);
    if (entry) {
      const found = byName.get(entry.name) ?? [];
      if (found.length !== 1) return { problem: `${id} (${entry.name}) appears ${found.length} times in the dumps` };
      if (!found[0]!.startsWith(entry.prefix)) return { problem: `${id} (${entry.name}) has version ${found[0]!.slice(0, 12)} in the dumps, not ${entry.prefix} as the drafts record` };
      return found[0]!;
    }
    const subject = /^SUB:([A-Za-z0-9]+)-(hu|en)$/u.exec(id);
    if (subject) {
      const names = [...byName.keys()].filter(name => name.startsWith(`${subject[1]}-${subject[2]}-`));
      if (names.length !== 1) return { problem: `subject page ${id} matches ${names.length} documents of the dumps` };
      return byName.get(names[0]!)![0]!;
    }
    return { problem: `${id} is neither in the document table of the drafts nor a subject page` };
  };
}

interface DraftRecord {
  heading: string;
  lines: string[];
}

function records(markdown: string, section: RegExp): DraftRecord[] {
  const out: DraftRecord[] = [];
  let inSection = false;
  let current: DraftRecord | null = null;
  for (const line of markdown.split(/\r?\n/u)) {
    if (line.startsWith('## ')) {
      inSection = section.test(line);
      current = null;
      continue;
    }
    if (!inSection) continue;
    const heading = /^### (\S+)\s*$/u.exec(line);
    if (heading) {
      current = { heading: heading[1]!, lines: [] };
      out.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return out;
}

const field = (record: DraftRecord, name: string): string | undefined => {
  const prefix = `- ${name}: `;
  return record.lines.find(line => line.startsWith(prefix))?.slice(prefix.length).trim();
};

const authorAndDate = (record: DraftRecord): { author?: string; date?: string } => {
  const text = field(record, 'Author');
  if (!text) return {};
  const author = text.split(';')[0]!.trim();
  const date = draftDate(text.slice(text.indexOf(';') + 1));
  return { ...(author && { author }), ...(date && { date }) };
};

const kindOf = (text: string | undefined): QuestionKind | null => (text === undefined ? null : (KIND_NAMES[text.toLowerCase()] ?? (QuestionKindSchema.safeParse(text).success ? (text as QuestionKind) : null)));

export interface ConvertInput {
  drafts: string;
  questionSet: string;
  pilot: string;
  personal?: string;
  resolve: (id: string) => string | { problem: string };
  // The text of a block as the dump holds it; without it a quote is taken as written
  blockText?: (document: string, block: number) => string | undefined;
}

const cells = (row: string) => row.split(/\s*\|\s*/u).map(cell => normaliseText(cell)).filter(Boolean);

// The drafts quote a table row with its empty cells left out (docs/question-set.md, rule 11), which
// is then no substring of the block; the harness locates a unit by substring, so such a quote is
// replaced by the row as the dump holds it, without its leading and trailing empty cells, when the
// two hold the same cells in the same order (the comparison of code/tools/check_questions.py)
export function unitText(quote: string, block: string | undefined): string {
  if (block === undefined || normaliseText(block).includes(normaliseText(quote)) || !quote.includes('|')) return quote;
  if (cells(block).join(' | ') !== cells(quote).join(' | ')) return quote;
  return block.replace(/^(\s*\|)+\s*/u, '').replace(/(\s*\|)+\s*$/u, '');
}

export interface Conversion {
  questions: Question[];
  problems: string[];
}

const PILOT_REFUSAL = /^RC\d+$/u;

export function convertQuestionSet(input: ConvertInput): Conversion {
  const problems: string[] = [];
  const resolve = (id: string, owner: string): string | null => {
    const result = input.resolve(id);
    if (typeof result === 'string') return result;
    problems.push(`${owner}: ${result.problem}`);
    return null;
  };

  // The pilot questions in their checked encoding, without the development split of the pilot file
  const pilot = parseQuestionSet(input.pilot).map(({ split: _split, ...q }) => q as Question);
  checkPilotTexts(pilot, input.questionSet, problems);

  const answerable: Question[] = [...pilot.filter(q => q.set === 'answerable')];
  for (const record of records(input.drafts, /^## \d+\. Answerable pairs/u)) {
    const pairId = record.heading;
    const kind = kindOf(field(record, 'Primary kind'));
    if (!kind) problems.push(`${pairId}: no primary kind`);
    const groups = new Map<string, MarkedUnit[]>();
    for (const line of record.lines) {
      if (!line.trim().startsWith('- Unit:')) continue;
      const unit = /^\s*- Unit: (\S+) \| (.+?) \| block (\d+) \| group ([A-Z]) \| "(.*)"\s*$/u.exec(line);
      if (!unit) {
        problems.push(`${pairId}: unit line not understood: ${line.trim().slice(0, 80)}`);
        continue;
      }
      const document = resolve(unit[1]!, `${pairId} unit of block ${unit[3]}`);
      if (document === null) continue;
      const block = Number(unit[3]);
      const text = unitText(unit[5]!, input.blockText?.(document, block));
      groups.set(unit[4]!, [...(groups.get(unit[4]!) ?? []), { document, block, text, location: `${unit[1]}, ${unit[2]}` }]);
    }
    if (groups.size === 0) problems.push(`${pairId}: no marked unit`);
    const expectedAnswer = field(record, 'Expected answer');
    if (!expectedAnswer) problems.push(`${pairId}: no expected answer`);
    const validityNote = field(record, 'Validity');
    // A record without its kind or expected answer gives no question: no value is filled in for it
    if (!kind || !expectedAnswer) problems.push(`${pairId}: its questions are left out of the converted set until the record names its primary kind and expected answer`);
    const ids = new Set<string>();
    for (const line of record.lines) {
      const question = /^- (P\d+)-(HU|EN) \(answerable, pair (P\d+), (HU|EN), ([a-z ]+)\): (.+?)\s*$/u.exec(line);
      if (!question) continue;
      if (question[1] !== pairId || question[3] !== pairId || question[2] !== question[4] || kindOf(question[5]) !== kind) problems.push(`${pairId}: the question line ${question[1]}-${question[2]} does not agree with its record`);
      const language = question[2]!.toLowerCase() as 'hu' | 'en';
      ids.add(language);
      if (!kind || !expectedAnswer) continue;
      answerable.push({
        id: `${pairId}-${language}`,
        set: 'answerable',
        pairId,
        language,
        kind,
        question: question[6]!,
        groups: [...groups.values()].map(units => ({ units })),
        expectedAnswer,
        ...(validityNote && { validityNote }),
        ...authorAndDate(record)
      });
    }
    if (ids.size !== 2) problems.push(`${pairId}: ${ids.size} question lines, not a Hungarian and an English one`);
  }

  const refusal: Question[] = [];
  const pilotRefusals = new Map(pilot.filter(q => q.set === 'refusal').map(q => [q.id, q]));
  for (const record of records(input.drafts, /^## \d+\. Refusal questions/u)) {
    const set = /^refusal; Language: (HU|EN)$/u.exec(field(record, 'Set') ?? '');
    const asked = /^(.+?)(?: \((RC\d+)\))?$/u.exec(field(record, 'Question') ?? '');
    const kind = kindOf(field(record, 'Topic kind'));
    if (!set || !asked || !kind) {
      problems.push(`${record.heading}: the set, language, kind or question is missing`);
      continue;
    }
    const nearMiss = (field(record, 'Near-miss documents') ?? '').split(',').map(id => id.trim()).filter(Boolean);
    if (nearMiss.length === 0) problems.push(`${record.heading}: no near-miss documents`);
    const hashes = nearMiss.map(id => resolve(id, `${record.heading} near-miss document`));
    // Left out when any is unresolved, so the composition check reports the question
    const nearMissDocuments = hashes.every((h): h is string => h !== null) && hashes.length > 0 ? { nearMissDocuments: [...new Set(hashes)] } : {};
    const alias = asked[2];
    if (alias) {
      const pilotQuestion = pilotRefusals.get(alias);
      if (!pilotQuestion) {
        problems.push(`${record.heading}: the pilot file has no ${alias}`);
        continue;
      }
      if (pilotQuestion.question !== asked[1] || pilotQuestion.language !== set[1]!.toLowerCase()) problems.push(`${record.heading}: its question differs from ${alias} of the pilot file`);
      refusal.push({ ...pilotQuestion, ...nearMissDocuments });
      pilotRefusals.delete(alias);
      continue;
    }
    const trap = field(record, 'Trap');
    refusal.push({
      id: record.heading,
      set: 'refusal',
      pairId: null,
      language: set[1]!.toLowerCase() as 'hu' | 'en',
      kind,
      question: asked[1]!,
      groups: [],
      expectedAnswer: `No answer in the corpus.${trap ? ` Trap: ${trap}` : ''}`,
      ...nearMissDocuments,
      ...authorAndDate(record)
    });
  }
  for (const id of pilotRefusals.keys()) if (PILOT_REFUSAL.test(id)) problems.push(`pilot refusal candidate ${id} has no record among the refusal questions of the drafts, so it has no near-miss documents`);

  const personal = input.personal ? parseQuestionSet(input.personal) : [];
  for (const q of personal) if (q.set !== 'personal') problems.push(`${q.id} of the personal-form file is not a personal-form question`);

  const questions = [...answerable, ...refusal, ...personal];
  // The schema and the pair rules of the evaluation, on the lines the file would hold
  try {
    parseQuestionSet(questionSetContent(questions));
  } catch (error) {
    problems.push(`the converted set does not parse: ${(error as Error).message}`);
  }
  return { questions, problems };
}

// The texts of the pilot questions in docs/question-set.md (sections 2 and 3), which the pilot file encodes
function checkPilotTexts(pilot: readonly Question[], markdown: string, problems: string[]): void {
  const texts = new Map<string, string>();
  let pair: string | null = null;
  for (const line of markdown.split(/\r?\n/u)) {
    const heading = /^\*\*(SQ\d+),/u.exec(line);
    if (heading) pair = heading[1]!;
    const asked = /^- (HU|EN): (.+?)\s*$/u.exec(line);
    if (asked && pair) texts.set(`${pair}-${asked[1]!.toLowerCase()}`, asked[2]!);
    const candidate = /^- (RC\d+) \((HU|EN), [a-z ]+\): (.+?)\s*$/u.exec(line);
    if (candidate) texts.set(candidate[1]!, candidate[3]!);
  }
  for (const q of pilot) {
    const text = texts.get(q.id);
    if (text === undefined) problems.push(`pilot question ${q.id} is not in docs/question-set.md`);
    else if (!(q.id.startsWith('RC') ? text.startsWith(q.question) : text === q.question)) problems.push(`pilot question ${q.id} differs from docs/question-set.md`);
  }
}

// One question per line, the fields in the order of the pilot file
export function questionSetContent(questions: readonly Question[]): string {
  const order = ['id', 'set', 'pairId', 'language', 'kind', 'question', 'groups', 'expectedAnswer', 'nearMissDocuments', 'expectedTools', 'split', 'validityNote', 'author', 'date'];
  return (
    questions
      .map(q => {
        const record = q as unknown as { [key: string]: unknown };
        const known = order.filter(key => record[key] !== undefined).map(key => [key, record[key]]);
        const rest = Object.keys(record).filter(key => !order.includes(key) && record[key] !== undefined).map(key => [key, record[key]]);
        return JSON.stringify(Object.fromEntries([...known, ...rest]));
      })
      .join('\n') + '\n'
  );
}
