import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { blockOffsets, LanguageSchema, normaliseText } from '@rag/shared';
import { z } from 'zod';

// The question set and its ground truth (architecture.md, Section 10.1; docs/question-set.md,
// section 4). A marked unit is a sentence, list item or table row addressed by (document version,
// block) in the block dump; it is located by string search in the normalised text of its document
// version, so the hit rule works on spans and not on block boundaries. Units of one group are all
// required; any one complete group answers the question.

export const QuestionKindSchema = z.enum(['courses', 'requirements', 'deadlines', 'administrative_processes']);
export type QuestionKind = z.infer<typeof QuestionKindSchema>;

export const MarkedUnitSchema = z.object({
  // SHA-256 of the document version, as the block dump records it
  document: z.string().regex(/^[0-9a-f]{64}$/u),
  // 1-based block number in the dump
  block: z.number().int().positive(),
  text: z.string().min(1),
  // Page and section, sheet and row, or page heading, for the reader
  location: z.string().optional()
});
export type MarkedUnit = z.infer<typeof MarkedUnitSchema>;

export const QuestionSchema = z
  .object({
    id: z.string().min(1),
    set: z.enum(['answerable', 'refusal', 'personal']),
    pairId: z.string().min(1).nullable(),
    language: LanguageSchema,
    kind: QuestionKindSchema.nullable(),
    question: z.string().min(1),
    groups: z.array(z.object({ units: z.array(MarkedUnitSchema).min(1) })),
    expectedAnswer: z.string(),
    // The document versions a refusal question is a near miss on (SHA-256), which the split draw
    // keeps apart (split.ts)
    nearMissDocuments: z.array(z.string().regex(/^[0-9a-f]{64}$/u)).optional(),
    // The Neptun tools a personal-form question needs, which the tool-choice score reads
    // (tool-choice.ts); empty when the right answer calls no tool
    expectedTools: z.array(z.string().min(1)).optional(),
    // Drawn at the freeze by the split script with a recorded seed
    split: z.enum(['development', 'evaluation']).optional(),
    validityNote: z.string().optional(),
    author: z.string().optional(),
    date: z.iso.date().optional()
  })
  .refine(q => q.set !== 'answerable' || (q.groups.length > 0 && q.pairId !== null && q.kind !== null), {
    message: 'an answerable question needs a pair, a primary kind and at least one group of marked units'
  })
  .refine(q => q.set === 'answerable' || q.groups.length === 0, { message: 'only an answerable question has marked units' })
  .refine(q => q.set === 'refusal' || q.nearMissDocuments === undefined, { message: 'only a refusal question has near-miss documents' })
  .refine(q => q.set === 'personal' || q.expectedTools === undefined, { message: 'only a personal-form question has expected tools' });
export type Question = z.infer<typeof QuestionSchema>;

export interface QuestionSet {
  questions: Question[];
  // SHA-256 of the file as frozen, recorded in the run manifest
  checksum: string;
}

// One question per line (JSON Lines); blank lines are skipped
export function parseQuestionSet(content: string): Question[] {
  const questions = content.split(/\r?\n/u).flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      return [QuestionSchema.parse(JSON.parse(line))];
    } catch (error) {
      throw new Error(`question set line ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  const ids = new Set<string>();
  for (const q of questions) {
    if (ids.has(q.id)) throw new Error(`question id ${q.id} appears twice`);
    ids.add(q.id);
  }
  // A pair is one information need in both languages
  const pairs = new Map<string, Question[]>();
  for (const q of questions) if (q.pairId) pairs.set(q.pairId, [...(pairs.get(q.pairId) ?? []), q]);
  for (const [pairId, members] of pairs) {
    const languages = members.map(m => m.language).sort();
    if (members.length !== 2 || languages[0] !== 'en' || languages[1] !== 'hu') throw new Error(`pair ${pairId} must hold one Hungarian and one English question`);
    if (members[0]!.split !== members[1]!.split) throw new Error(`pair ${pairId} straddles the development and evaluation splits`);
  }
  return questions;
}

export function loadQuestionSet(file: string): QuestionSet {
  const bytes = readFileSync(file);
  return { questions: parseQuestionSet(bytes.toString('utf8')), checksum: createHash('sha256').update(bytes).digest('hex') };
}

// The normalised text of every document version in the block dump, with the start offset of each
// block: the same string the chunk offsets address (packages/shared, document-text.ts)
export interface DocumentText {
  text: string;
  offsets: number[];
  blocks: string[];
}

export function documentTextsFromDump(content: string): Map<string, DocumentText> {
  const byDocument = new Map<string, Array<{ block: number; text: string }>>();
  for (const line of content.split(/\r?\n/u)) {
    if (!line.trim()) continue;
    const record = JSON.parse(line) as { sha256: string; block: number; text: string };
    const list = byDocument.get(record.sha256) ?? [];
    list.push({ block: record.block, text: record.text });
    byDocument.set(record.sha256, list);
  }
  const texts = new Map<string, DocumentText>();
  for (const [sha256, records] of byDocument) {
    records.sort((x, y) => x.block - y.block);
    records.forEach((record, i) => {
      if (record.block !== i + 1) throw new Error(`the dump of ${sha256} lacks block ${i + 1}`);
    });
    const blocks = records.map(record => normaliseText(record.text));
    texts.set(sha256, { text: blocks.join(' '), offsets: blockOffsets(blocks), blocks });
  }
  return texts;
}

export interface Span {
  // Document version key: the SHA-256 of its content
  document: string;
  start: number;
  end: number;
}

export interface ResolvedQuestion extends Question {
  // One list of required spans per group; a group with an unlocated unit is left out
  spanGroups: Span[][];
  unlocated: Array<{ unit: MarkedUnit; reason: string }>;
  // Units found once in their document version but not in their recorded block, with the block
  // that holds them: located, and reported so the record can be corrected
  relocated: Array<{ unit: MarkedUnit; block: number }>;
}

// A located unit with the 1-based block its span starts in
export interface LocatedSpan extends Span {
  block: number;
}

function occurrences(haystack: string, needle: string): number[] {
  const found: number[] = [];
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) found.push(at);
  return found;
}

// Locates each marked unit: first inside its block, then elsewhere in its document version, but
// only when the text occurs there exactly once, so an ambiguous unit never matches by chance
export function locateUnit(unit: MarkedUnit, texts: ReadonlyMap<string, DocumentText>): LocatedSpan | string {
  const doc = texts.get(unit.document);
  if (!doc) return 'document version not in the dump';
  const needle = normaliseText(unit.text);
  const block = doc.blocks[unit.block - 1];
  if (block !== undefined) {
    const at = block.indexOf(needle);
    if (at !== -1) return { document: unit.document, start: doc.offsets[unit.block - 1]! + at, end: doc.offsets[unit.block - 1]! + at + needle.length, block: unit.block };
  }
  const elsewhere = occurrences(doc.text, needle);
  if (elsewhere.length > 1) return `text not in block ${unit.block} and found ${elsewhere.length} times elsewhere in the document version, so its place is ambiguous`;
  if (elsewhere.length === 1) {
    const start = elsewhere[0]!;
    // The block whose start is the last one at or before the span
    const index = doc.offsets.reduce((found, offset, i) => (offset <= start ? i : found), 0);
    return { document: unit.document, start, end: start + needle.length, block: index + 1 };
  }
  return 'text not found in the normalised document text';
}

export function resolveQuestion(question: Question, texts: ReadonlyMap<string, DocumentText>): ResolvedQuestion {
  const unlocated: ResolvedQuestion['unlocated'] = [];
  const relocated: ResolvedQuestion['relocated'] = [];
  const spanGroups: Span[][] = [];
  for (const group of question.groups) {
    const spans: Span[] = [];
    for (const unit of group.units) {
      const located = locateUnit(unit, texts);
      if (typeof located === 'string') {
        unlocated.push({ unit, reason: located });
        continue;
      }
      if (located.block !== unit.block) relocated.push({ unit, block: located.block });
      spans.push({ document: located.document, start: located.start, end: located.end });
    }
    if (spans.length === group.units.length) spanGroups.push(spans);
  }
  return { ...question, spanGroups, unlocated, relocated };
}
