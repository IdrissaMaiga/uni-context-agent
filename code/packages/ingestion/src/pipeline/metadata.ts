import type { Prisma } from '@rag/db';
import { detectLanguage } from '@rag/retrieval';
import type { DocumentType, Language, ParsedDocument } from '@rag/shared';
import { writeDocumentGuarded } from './documents.ts';
import { dateOf, FETCHER_ACTOR, isoDate, type Client } from './types.ts';

// Metadata of a fetched document (architecture.md, Sections 4.1, 5.1 and 5.3): derived from the
// source defaults and the parsed text, and applied to the document field by field, skipping the
// fields an administrator locked by editing them. The title is the document's first main heading,
// the type and the programmes come from the source, the language is detected on the text with the
// source default as the fallback, and the validity window comes from a date in the text such as
// "hatályos 2026. szeptember 1-jétől", from the academic year in the title, or from the source's
// validity rule. The frozen snapshot carries hand-set metadata and is never derived again.

export const METADATA_FIELDS = ['title', 'documentType', 'programmes', 'language', 'validFrom', 'validTo'] as const;
export type MetadataField = (typeof METADATA_FIELDS)[number];

export interface DocumentMetadata {
  title: string;
  documentType: DocumentType;
  programmes: string[];
  language: Language;
  // ISO dates
  validFrom: string | null;
  validTo: string | null;
}

export interface SourceDefaults {
  name: string;
  defaultDocumentType: DocumentType | null;
  defaultProgrammes: string[];
  defaultLanguage: Language | null;
  defaultValidity: string | null;
}

export const MAX_TITLE_LENGTH = 300;
const LANGUAGE_SAMPLE = 6000;

const HU_MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const pad = (n: number) => String(n).padStart(2, '0');

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function blockText(block: ParsedDocument['blocks'][number]): string {
  return 'text' in block ? block.text : block.cells.join(' ');
}

export function deriveTitle(parsed: ParsedDocument, fallback: string): string {
  const headings = parsed.blocks.filter((block): block is Extract<typeof block, { type: 'heading' }> => block.type === 'heading');
  const main = headings.find(block => block.level === 1) ?? headings[0];
  const title = main?.text.replace(/\s+/gu, ' ').trim();
  return (title || fallback).slice(0, MAX_TITLE_LENGTH);
}

// "hatályos 2026. szeptember 1-jétől", "hatályba lép 2026. 09. 01.", "valid from 1 September 2026",
// "in force from 2026-09-01": the first such date of the text starts the validity window
export function validFromText(text: string): string | null {
  const hu = new RegExp(`(?:hatályos|hatályba\\s+lép|hatályba\\s+lépés\\s+napja)\\D{0,40}?(\\d{4})\\.\\s*(${HU_MONTHS.join('|')}|\\d{1,2}\\.?)\\s*(\\d{1,2})`, 'iu');
  const huMatch = hu.exec(text);
  if (huMatch) {
    const monthText = huMatch[2]!.toLowerCase().replace(/\.$/u, '');
    const month = /^\d+$/u.test(monthText) ? Number(monthText) : HU_MONTHS.indexOf(monthText) + 1;
    const date = validDate(Number(huMatch[1]), month, Number(huMatch[3]));
    if (date) return date;
  }
  const enMatch = new RegExp(`(?:valid|effective|in\\s+force)\\s+(?:from|as\\s+of)\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s+(${EN_MONTHS.join('|')})\\s+(\\d{4})`, 'iu').exec(text);
  if (enMatch) {
    const date = validDate(Number(enMatch[3]), EN_MONTHS.indexOf(enMatch[2]!.toLowerCase()) + 1, Number(enMatch[1]));
    if (date) return date;
  }
  const isoMatch = /(?:hatályos|valid\s+from|effective\s+from|in\s+force\s+from)\D{0,20}?(\d{4})-(\d{2})-(\d{2})/iu.exec(text);
  if (isoMatch) return validDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  return null;
}

// "2026/2027" or "2026/27" in a title: the academic year, 1 September to 31 August
export function academicYear(title: string): { validFrom: string; validTo: string } | null {
  const match = /\b(20\d{2})\s*\/\s*(20\d{2}|\d{2})\b/u.exec(title);
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2]!.length === 2 ? Math.floor(start / 100) * 100 + Number(match[2]) : Number(match[2]);
  if (end !== start + 1) return null;
  return { validFrom: `${start}-09-01`, validTo: `${end}-08-31` };
}

// The source's validity rule: "YYYY-MM-DD..YYYY-MM-DD", either side may be left empty
export function validityRule(rule: string | null): { validFrom: string | null; validTo: string | null } | null {
  const match = /^\s*(\d{4}-\d{2}-\d{2})?\s*\.\.\s*(\d{4}-\d{2}-\d{2})?\s*$/u.exec(rule ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  return { validFrom: match[1] ?? null, validTo: match[2] ?? null };
}

export function deriveMetadata(parsed: ParsedDocument, source: SourceDefaults): DocumentMetadata {
  const title = deriveTitle(parsed, source.name);
  const text = parsed.blocks.map(blockText).join('\n');
  const language = detectLanguage(text.slice(0, LANGUAGE_SAMPLE), source.defaultLanguage ?? 'hu');
  const fromText = validFromText(text);
  const window = fromText ? { validFrom: fromText, validTo: null } : (academicYear(title) ?? validityRule(source.defaultValidity) ?? { validFrom: null, validTo: null });
  return {
    title,
    documentType: source.defaultDocumentType ?? 'procedure',
    programmes: [...source.defaultProgrammes],
    language,
    validFrom: window.validFrom,
    validTo: window.validTo
  };
}

const sameValue = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

// The fields of a proposal that differ from the document and are not locked, and the locked ones
// the proposal would have changed (kept as edited)
export function unlockedChanges(current: DocumentMetadata, proposed: Partial<DocumentMetadata>, locked: readonly string[]): { changes: Partial<DocumentMetadata>; kept: MetadataField[] } {
  const changes: Partial<DocumentMetadata> = {};
  const kept: MetadataField[] = [];
  for (const field of METADATA_FIELDS) {
    if (!(field in proposed) || sameValue(proposed[field], current[field])) continue;
    if (locked.includes(field)) kept.push(field);
    else (changes as Record<string, unknown>)[field] = proposed[field];
  }
  return { changes, kept };
}

export function metadataData(changes: Partial<DocumentMetadata>): Prisma.DocumentUpdateInput {
  const data: Record<string, unknown> = { ...changes };
  if ('validFrom' in changes) data.validFrom = dateOf(changes.validFrom);
  if ('validTo' in changes) data.validTo = dateOf(changes.validTo);
  return data as Prisma.DocumentUpdateInput;
}

export interface DerivedOutcome {
  changed: MetadataField[];
  kept: MetadataField[];
}

// Applies a derived proposal to the unlocked fields of a document, with an `edited` event by the
// fetcher that names what changed and what stayed as the administrator set it. The write goes
// under the document's version and in one transaction with its event (documents.ts): a lock that
// an administrator commits meanwhile makes the write miss, the row is read again, and the newly
// locked field is kept.
export async function applyDerivedMetadata(db: Client, documentId: string, proposed: Partial<DocumentMetadata>): Promise<DerivedOutcome> {
  const run = async (tx: Client): Promise<DerivedOutcome> => {
    let outcome: DerivedOutcome = { changed: [], kept: [] };
    let sourceId: string | null = null;
    const written = await writeDocumentGuarded(tx, documentId, document => {
      sourceId = document.sourceId;
      const current = { ...document, validFrom: isoDate(document.validFrom), validTo: isoDate(document.validTo) } as DocumentMetadata;
      const { changes, kept } = unlockedChanges(current, proposed, document.lockedFields);
      outcome = { changed: Object.keys(changes) as MetadataField[], kept };
      if (outcome.changed.length === 0) return null;
      return metadataData(changes) as Prisma.DocumentUpdateManyMutationInput;
    });
    if (outcome.changed.length === 0 && outcome.kept.length === 0) return outcome;
    if (!sourceId) return outcome;
    const changes = Object.fromEntries(outcome.changed.map(field => [field, proposed[field] ?? null]));
    await tx.registryEvent.create({
      data: {
        subject: 'document',
        subjectId: documentId,
        sourceId,
        actor: FETCHER_ACTOR,
        action: 'edited',
        detail: { derived: changes as Prisma.InputJsonObject, ...(outcome.kept.length > 0 && { locked: outcome.kept }), ...(written && { version: written.version }) }
      }
    });
    return outcome;
  };
  return '$transaction' in db ? (db as unknown as { $transaction: <T>(fn: (tx: Client) => Promise<T>) => Promise<T> }).$transaction(run) : run(db);
}
