import { terms } from '@rag/retrieval';
import type { Language } from '@rag/shared';
import { checkComposition } from './composition.ts';
import type { ResolvedQuestion, Span } from './questions.ts';
import { quantile } from './stats.ts';

// The descriptive measures of the corpus and the question set for chapter 8.3.1 (docs/evaluation-method.md,
// sections 1 and 7): how far the source cap was used, how many distinct documents each question
// rests on, which marked units no single chunk of a configuration holds (they can be retrieved only
// by joining chunks), the median chunk length and the number of such chunks the context budget
// admits, and the share of the question's stems found in its answer units (questions written with
// the source in view favour lexical retrieval; evaluation method, section 7). Nothing here calls a model or
// the database; the chunk spans come from a store.

export interface DescribedDocument {
  language: Language;
  family: string;
}

export interface ChunkSpan {
  // SHA-256 of the document version
  document: string;
  bodyStart: number;
  bodyEnd: number;
  tokenCount: number;
}

export interface QuestionDocuments {
  questionId: string;
  documents: number;
  families: number;
}

export interface StemOverlap {
  questionId: string;
  language: Language;
  // The best group: the share of the question's distinct stems found among the stems of its units
  overlap: number;
  sameLanguage: boolean;
}

export interface ConfigurationMeasures {
  configuration: string;
  chunks: number;
  medianTokens: number;
  // The context budget over the median chunk length: about how many chunks one context holds
  chunksPerBudget: number;
  // Marked units no single chunk body covers, as "<question> <document prefix>:<start>-<end>"
  unitsWithoutSingleChunk: string[];
  units: number;
}

export interface Description {
  questions: { answerable: number; pairs: number; refusal: number; personal: number };
  // Over the evaluation pairs when the question file has a split, the pairs the measured results
  // rest on; over every pair of an unsplit file
  sourceCap: { cap: number; scope: 'evaluation' | 'all'; distinctDocuments: number; largest: number; pairsPerFamily: Array<{ family: string; pairs: string[] }> };
  documentsPerQuestion: { perQuestion: QuestionDocuments[]; median: number; max: number; multiDocument: number };
  stemOverlap: { perQuestion: StemOverlap[]; median: number; medianSameLanguage: number; medianOtherLanguage: number };
  configurations: ConfigurationMeasures[];
}

const median = (values: readonly number[]) => quantile([...values].sort((x, y) => x - y), 0.5);

// The share of the question's distinct stems (stop words removed, each in its own language's
// stemmer, as BM25 reads them) that the units of one group contain; the best group counts
export function stemOverlap(question: string, questionLanguage: Language, groups: ReadonlyArray<ReadonlyArray<{ text: string; language: Language }>>): number {
  const asked = new Set(terms(question, questionLanguage));
  if (asked.size === 0 || groups.length === 0) return 0;
  return Math.max(
    ...groups.map(group => {
      const found = new Set(group.flatMap(unit => terms(unit.text, unit.language)));
      return [...asked].filter(term => found.has(term)).length / asked.size;
    })
  );
}

// Whether one chunk body of the unit's document version covers the whole span
export function heldBySingleChunk(span: Span, chunks: readonly ChunkSpan[]): boolean {
  return chunks.some(chunk => chunk.document === span.document && chunk.bodyStart <= span.start && span.end <= chunk.bodyEnd);
}

export interface DescribeInput {
  questions: readonly ResolvedQuestion[];
  documents: ReadonlyMap<string, DescribedDocument>;
  sourceCap: number;
  contextBudget: number;
  // The chunk spans of each configuration over the frozen corpus; empty without the database
  chunks: ReadonlyMap<string, readonly ChunkSpan[]>;
}

export function describeSet(input: DescribeInput): Description {
  const { questions, documents } = input;
  const answerable = questions.filter(q => q.set === 'answerable');
  const info = (document: string) => {
    const found = documents.get(document);
    if (!found) throw new Error(`document version ${document.slice(0, 12)} is not in the snapshot`);
    return found;
  };

  // The source cap is read over the evaluation pairs when the file has a split, else over every pair
  const split = questions.some(q => q.split !== undefined);
  const capQuestions = split ? questions.filter(q => q.split === 'evaluation') : questions;
  const pairsPerFamily = checkComposition(capQuestions, { family: document => documents.get(document)?.family, sourceCap: input.sourceCap }).pairsPerFamily;

  const perQuestion = answerable.map(q => {
    const units = q.groups.flatMap(g => g.units.map(u => u.document));
    return { questionId: q.id, documents: new Set(units).size, families: new Set(units.map(d => info(d).family)).size };
  });

  const overlaps = answerable.map(q => {
    const groups = q.groups.map(g => g.units.map(u => ({ text: u.text, language: info(u.document).language })));
    const languages = new Set(groups.flat().map(u => u.language));
    return { questionId: q.id, language: q.language, overlap: stemOverlap(q.question, q.language, groups), sameLanguage: languages.has(q.language) };
  });

  const configurations = [...input.chunks].map(([configuration, chunks]) => {
    const missing: string[] = [];
    let units = 0;
    for (const q of answerable)
      for (const span of q.spanGroups.flat()) {
        units++;
        if (!heldBySingleChunk(span, chunks)) missing.push(`${q.id} ${span.document.slice(0, 12)}:${span.start}-${span.end}`);
      }
    const medianTokens = median(chunks.map(c => c.tokenCount));
    return { configuration, chunks: chunks.length, medianTokens, chunksPerBudget: Math.floor(input.contextBudget / medianTokens), unitsWithoutSingleChunk: missing, units };
  });

  const counts = perQuestion.map(q => q.documents);
  return {
    questions: {
      answerable: answerable.length,
      pairs: new Set(answerable.map(q => q.pairId)).size,
      refusal: questions.filter(q => q.set === 'refusal').length,
      personal: questions.filter(q => q.set === 'personal').length
    },
    sourceCap: { cap: input.sourceCap, scope: split ? 'evaluation' : 'all', distinctDocuments: pairsPerFamily.length, largest: pairsPerFamily[0]?.pairs.length ?? 0, pairsPerFamily },
    documentsPerQuestion: { perQuestion, median: median(counts), max: Math.max(0, ...counts), multiDocument: counts.filter(n => n > 1).length },
    stemOverlap: {
      perQuestion: overlaps,
      median: median(overlaps.map(o => o.overlap)),
      medianSameLanguage: median(overlaps.filter(o => o.sameLanguage).map(o => o.overlap)),
      medianOtherLanguage: median(overlaps.filter(o => !o.sameLanguage).map(o => o.overlap))
    },
    configurations
  };
}

const fixed = (value: number, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');

export function descriptionMarkdown(file: string, d: Description): string {
  return [
    `# Description of ${file}`,
    '',
    `${d.questions.pairs} pairs (${d.questions.answerable} answerable questions), ${d.questions.refusal} refusal questions, ${d.questions.personal} personal-form questions.`,
    '',
    '## Source cap',
    '',
    d.sourceCap.scope === 'evaluation'
      ? `The evaluation pairs rest on ${d.sourceCap.distinctDocuments} distinct documents (two language versions counting as one); the largest number of evaluation pairs from one of them is ${d.sourceCap.largest} (cap ${d.sourceCap.cap}).`
      : `The pairs rest on ${d.sourceCap.distinctDocuments} distinct documents (two language versions counting as one); the largest number of pairs from one of them is ${d.sourceCap.largest} (cap ${d.sourceCap.cap}). The question file has no split, so every pair is counted; with a split the cap is read over the evaluation pairs.`,
    '',
    '| Document | Pairs |',
    '|---|---|',
    ...d.sourceCap.pairsPerFamily.map(f => `| ${f.family} | ${f.pairs.length} (${f.pairs.join(', ')}) |`),
    '',
    '## Documents per question',
    '',
    `Median ${fixed(d.documentsPerQuestion.median, 1)}, largest ${d.documentsPerQuestion.max}; ${d.documentsPerQuestion.multiDocument} of ${d.documentsPerQuestion.perQuestion.length} answerable questions mark units in more than one document version (alternative groups included).`,
    '',
    '## Stem overlap of question and answer',
    '',
    `Median share of the question's stems found in its best group of units: ${fixed(d.stemOverlap.median)} over all answerable questions, ${fixed(d.stemOverlap.medianSameLanguage)} where a group lies in the question's language, ${fixed(d.stemOverlap.medianOtherLanguage)} where none does.`,
    '',
    '## Chunk configurations',
    '',
    ...(d.configurations.length === 0
      ? ['Not measured: the chunk spans need the database.', '']
      : [
          '| Configuration | Chunks | Median tokens | Chunks per budget | Units no single chunk holds |',
          '|---|---|---|---|---|',
          ...d.configurations.map(c => `| ${c.configuration} | ${c.chunks} | ${fixed(c.medianTokens, 0)} | ${c.chunksPerBudget} | ${c.unitsWithoutSingleChunk.length} of ${c.units} |`),
          ''
        ])
  ].join('\n');
}
