import { readFileSync } from 'node:fs';
import { LanguageSchema, normaliseText, type Language } from '@rag/shared';
import { z } from 'zod';
import { questionRecall, type GapIsBlank, type RetrievedChunk } from './metrics.ts';
import { locateUnit, type DocumentText, type Span } from './questions.ts';

// The answer probe (its runs in docs/probes/): questions run through the production chat path, each
// answer graded against an expected answer, and each failure assigned to the stage that caused it.
// It is development material for the answer side of the system (prompt, citations, post-check,
// the chat's retrieval additions); it measures nothing that the evaluation of Section 10 compares,
// and its questions are written apart from the question set.

export const ProbeUnitSchema = z.object({
  // SHA-256 of the document version, as the block dump records it
  document: z.string().regex(/^[0-9a-f]{64}$/u),
  block: z.number().int().positive(),
  text: z.string().min(1),
  // File name of the document in the dump, for the reader
  source: z.string().optional()
});
export type ProbeUnit = z.infer<typeof ProbeUnitSchema>;

export const ProbeSchema = z
  .object({
    id: z.string().min(1),
    // "probe" for the questions of the probe set, "pilot" for the pilot questions of 15 October
    group: z.enum(['probe', 'pilot']),
    language: LanguageSchema,
    docType: z.string().min(1),
    // cross_lingual, date, number, two_facts, table, near_miss
    traits: z.array(z.string()),
    answerable: z.boolean(),
    question: z.string().min(1),
    // Earlier turns of the conversation, for a follow-up question; the answers are fixed texts
    history: z.array(z.object({ question: z.string().min(1), answer: z.string().min(1) })).optional(),
    expectedAnswer: z.string().min(1),
    // Any one complete group of units answers the question; empty for a question the corpus cannot answer
    groups: z.array(z.object({ units: z.array(ProbeUnitSchema).min(1) }))
  })
  .refine(p => p.answerable === p.groups.length > 0, { message: 'an answerable probe needs units, and only an answerable probe has them' });
export type Probe = z.infer<typeof ProbeSchema>;

export function parseProbes(content: string): Probe[] {
  const probes = content.split(/\r?\n/u).flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      return [ProbeSchema.parse(JSON.parse(line))];
    } catch (error) {
      throw new Error(`probe file line ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  const ids = new Set<string>();
  for (const probe of probes) {
    if (ids.has(probe.id)) throw new Error(`probe id ${probe.id} appears twice`);
    ids.add(probe.id);
  }
  return probes;
}

export function loadProbes(file: string): Probe[] {
  return parseProbes(readFileSync(file, 'utf8'));
}

// The spans of each group; a group with a unit that cannot be located is left out and reported
export function probeSpanGroups(probe: Probe, texts: ReadonlyMap<string, DocumentText>): { spanGroups: Span[][]; unlocated: string[] } {
  const spanGroups: Span[][] = [];
  const unlocated: string[] = [];
  for (const group of probe.groups) {
    const spans: Span[] = [];
    for (const unit of group.units) {
      const located = locateUnit(unit, texts);
      if (typeof located === 'string') unlocated.push(`${unit.document.slice(0, 12)} block ${unit.block}: ${located}`);
      else spans.push({ document: located.document, start: located.start, end: located.end });
    }
    if (spans.length === group.units.length) spanGroups.push(spans);
  }
  return { spanGroups, unlocated };
}

// A context chunk as the probe reads it: its body span in the document version and its text
export interface ProbeChunk extends RetrievedChunk {
  text: string;
}

// Whether the expected source text lies in the context: by the span rule of the evaluation (any one
// complete group covered by the union of the chunk bodies), and, as a check on it, by a normalised
// substring test of every unit of one group against the chunk texts
export interface Coverage {
  spanRecall: number;
  substring: boolean;
  inContext: boolean;
}

export function contextCoverage(probe: Probe, spanGroups: readonly Span[][], chunks: readonly ProbeChunk[], gapIsBlank?: GapIsBlank): Coverage {
  if (!probe.answerable) return { spanRecall: 0, substring: false, inContext: false };
  const spanRecall = spanGroups.length > 0 ? questionRecall(spanGroups, chunks, gapIsBlank) : 0;
  const texts = chunks.map(chunk => normaliseText(chunk.text));
  const substring = probe.groups.some(group => group.units.every(unit => texts.some(text => text.includes(normaliseText(unit.text)))));
  return { spanRecall, substring, inContext: spanRecall >= 1 || substring };
}

// The best rank at which a ranked chunk overlaps an expected unit, kept in the context or dropped
export function bestExpectedRank(spanGroups: readonly Span[][], ranked: ReadonlyArray<RetrievedChunk & { rank: number }>): number | null {
  const spans = spanGroups.flat();
  let best: number | null = null;
  for (const chunk of ranked) {
    const hit = spans.some(span => span.document === chunk.document && chunk.bodyStart < span.end && span.start < chunk.bodyEnd);
    if (hit && (best === null || chunk.rank < best)) best = chunk.rank;
  }
  return best;
}

// What the student was shown: an answer, the not-found answer without a model call (the evidence
// gate failed), a refusal of the model, or an answer the post-check replaced
export type ProbeOutcome = 'answer' | 'not_found' | 'refusal' | 'replaced' | 'error';

export function probeOutcome(record: { outcome: 'answer' | 'not_found' | 'error'; replaced: string | null; provider: string | null }): ProbeOutcome {
  if (record.outcome === 'error') return 'error';
  if (record.outcome === 'answer') return 'answer';
  if (record.provider === null) return 'not_found';
  return record.replaced === 'not_found' ? 'refusal' : record.replaced === null ? 'refusal' : 'replaced';
}

export const GRADES = ['correct', 'partially_correct', 'wrong', 'wrongly_refused', 'correctly_refused'] as const;
export type Grade = (typeof GRADES)[number];

// A declined answer needs no judge: it is right for a question the corpus cannot answer and wrong
// for any other
export function gradeWithoutJudge(probe: Pick<Probe, 'answerable'>, outcome: ProbeOutcome): Grade | null {
  if (outcome === 'answer') return null;
  if (outcome === 'error') return probe.answerable ? 'wrongly_refused' : 'correctly_refused';
  return probe.answerable ? 'wrongly_refused' : 'correctly_refused';
}

export const JUDGE_SYSTEM = [
  'You grade the answers of a university study assistant against a reference answer written by a person who read the source documents.',
  'Grades:',
  'correct: the answer states every fact the question asks for, with the values of the reference (numbers, dates, amounts, codes and names must match), and states nothing that contradicts the reference. Extra true detail is allowed.',
  'partially_correct: the answer states some of the asked facts correctly but misses or blurs others, and contradicts nothing.',
  'wrong: the answer gives a different value, contradicts the reference, answers a different question, or gives a concrete answer when the reference says the documents do not contain one.',
  'wrongly_refused: the reference has an answer, but the assistant says that its documents do not contain it.',
  'correctly_refused: the reference says the documents do not contain the answer, and the assistant says so; naming related sources is allowed.',
  'The question and the answer may be in Hungarian or English; the language does not affect the grade. Citation markers such as [2] are not facts.',
  'Reply with one JSON object and nothing else: {"grade": "<grade>", "reason": "<one short sentence>"}'
].join('\n');

export function judgeUserMessage(probe: Pick<Probe, 'question' | 'expectedAnswer' | 'answerable'>, answerText: string): string {
  return [
    `Question: ${probe.question}`,
    `Reference answer${probe.answerable ? '' : ' (the documents do not contain an answer)'}: ${probe.expectedAnswer}`,
    `Assistant answer: ${answerText}`
  ].join('\n\n');
}

export interface JudgeVerdict {
  grade: Grade | 'unparsed';
  reason: string;
}

export function parseJudgeVerdict(text: string): JudgeVerdict {
  const match = text.match(/\{[\s\S]*\}/u);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { grade?: unknown; reason?: unknown };
      const grade = typeof parsed.grade === 'string' ? parsed.grade.trim().toLowerCase().replace(/[\s-]+/gu, '_') : '';
      if ((GRADES as readonly string[]).includes(grade)) return { grade: grade as Grade, reason: typeof parsed.reason === 'string' ? parsed.reason.trim() : '' };
    } catch {
      // falls through to the unparsed verdict
    }
  }
  return { grade: 'unparsed', reason: text.trim().slice(0, 200) };
}

// The stage a failure is assigned to. A correct answer and a correct refusal are "ok". For an
// answerable question whose expected source is not in the context, the miss is cross-lingual when
// every document holding the answer is in the other language; with the source in the context, a
// declined answer is a gate or refusal error and a wrong or incomplete one a generation error. An
// answer to a question the corpus cannot answer is a generation error (it rests on no evidence).
export type Stage = 'ok' | 'retrieval_miss' | 'cross_lingual_miss' | 'gate_or_refusal_error' | 'generation_error' | 'error' | 'ungraded';

export function classifyStage(input: { answerable: boolean; grade: Grade | 'unparsed'; outcome: ProbeOutcome; inContext: boolean; crossLingualOnly: boolean }): Stage {
  if (input.grade === 'correct' || input.grade === 'correctly_refused') return 'ok';
  if (input.outcome === 'error') return 'error';
  if (input.grade === 'unparsed') return 'ungraded';
  if (!input.answerable) return 'generation_error';
  if (!input.inContext) return input.crossLingualOnly ? 'cross_lingual_miss' : 'retrieval_miss';
  return input.outcome === 'answer' ? 'generation_error' : 'gate_or_refusal_error';
}

// True when every document that holds an expected unit is in the other language than the question
export function crossLingualOnly(probe: Pick<Probe, 'language' | 'groups'>, documentLanguage: ReadonlyMap<string, Language>): boolean {
  const languages = probe.groups.flatMap(group => group.units.map(unit => documentLanguage.get(unit.document)));
  return languages.length > 0 && languages.every(language => language !== undefined && language !== probe.language);
}

// One row of results.jsonl
export interface ProbeResult {
  id: string;
  group: Probe['group'];
  language: Language;
  docType: string;
  traits: string[];
  answerable: boolean;
  question: string;
  expectedAnswer: string;
  outcome: ProbeOutcome;
  replaced: string | null;
  answer: string;
  answerLanguage: Language | null;
  citations: number[];
  invalidCitations: number[];
  cited: Array<{ citation: number; title: string }>;
  gate: { passed: boolean; score: number | null; threshold: number } | null;
  context: Array<{ citation: number; rank: number; title: string; language: Language; section: string; page: number | null; text: string }>;
  expected: Coverage & { bestRank: number | null; bestRankDropReason: string | null; crossLingualOnly: boolean; unlocated: string[] };
  latencyMs: number;
  retrievalMs: number | null;
  provider: string | null;
  model: string | null;
  servedBy: string | null;
  generation: { usd: number; promptTokens: number; completionTokens: number; calls: number };
  judge: { grade: Grade | 'unparsed'; reason: string; usd: number; servedBy: string | null; judged: boolean };
  stage: Stage;
  // Runs of the question; more than one when the generator was unavailable
  attempts: number;
  // The query of the cross-lingual addition and the rewrite of a follow-up, as the trace holds them
  translation?: string | null;
  rewrite?: string | null;
}

const STAGES: readonly Stage[] = ['ok', 'retrieval_miss', 'cross_lingual_miss', 'gate_or_refusal_error', 'generation_error', 'error', 'ungraded'];
const GRADE_COLUMNS: ReadonlyArray<Grade | 'unparsed'> = [...GRADES, 'unparsed'];

function countBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return map;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((x, y) => x - y);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export interface ProbeTotals {
  questions: number;
  grades: Record<string, number>;
  stages: Record<string, number>;
  generationUsd: number;
  judgeUsd: number;
  latencyMedianMs: number;
}

export function probeTotals(results: readonly ProbeResult[]): ProbeTotals {
  const grades = Object.fromEntries(GRADE_COLUMNS.map(grade => [grade, results.filter(r => r.judge.grade === grade).length]));
  const stages = Object.fromEntries(STAGES.map(stage => [stage, results.filter(r => r.stage === stage).length]));
  return {
    questions: results.length,
    grades,
    stages,
    generationUsd: results.reduce((sum, r) => sum + r.generation.usd, 0),
    judgeUsd: results.reduce((sum, r) => sum + r.judge.usd, 0),
    latencyMedianMs: median(results.map(r => r.latencyMs))
  };
}

export function probeSummaryLine(label: string, results: readonly ProbeResult[]): string {
  const t = probeTotals(results);
  const ok = t.stages.ok ?? 0;
  return `answer-probe ${label}: ${ok}/${t.questions} ok (correct ${t.grades.correct}, partial ${t.grades.partially_correct}, wrong ${t.grades.wrong}, wrongly refused ${t.grades.wrongly_refused}, correctly refused ${t.grades.correctly_refused}); failures by stage: retrieval ${t.stages.retrieval_miss}, cross-lingual ${t.stages.cross_lingual_miss}, gate or refusal ${t.stages.gate_or_refusal_error}, generation ${t.stages.generation_error}, error ${t.stages.error}; cost USD ${(t.generationUsd + t.judgeUsd).toFixed(4)}`;
}

function gradeTable(title: string, groups: Map<string, ProbeResult[]>): string[] {
  return [
    `| ${title} | Questions | ${GRADE_COLUMNS.join(' | ')} | ${STAGES.filter(s => s !== 'ok').join(' | ')} |`,
    `|---|---|${GRADE_COLUMNS.map(() => '---').join('|')}|${STAGES.filter(s => s !== 'ok').map(() => '---').join('|')}|`,
    ...[...groups.entries()]
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
      .map(([name, items]) => {
        const t = probeTotals(items);
        return `| ${name} | ${items.length} | ${GRADE_COLUMNS.map(g => t.grades[g]).join(' | ')} | ${STAGES.filter(s => s !== 'ok').map(s => t.stages[s]).join(' | ')} |`;
      }),
    ''
  ];
}

export interface ProbeRunInfo {
  label: string;
  date: string;
  probeFile: string;
  configuration: string;
  generator: string;
  judge: string;
  crossLingual: boolean;
}

export function probeSummaryMarkdown(info: ProbeRunInfo, results: readonly ProbeResult[]): string {
  const t = probeTotals(results);
  const failures = results.filter(r => r.stage !== 'ok');
  return [
    `# Answer probe ${info.label}`,
    '',
    `Run on ${info.date} with ${info.probeFile}. Retrieval: ${info.configuration}; cross-lingual query ${info.crossLingual ? 'on' : 'off'}. Generator ${info.generator}. Judge ${info.judge}, temperature 0.`,
    `Every question went through the chat's answer pipeline in process, without a Neptun link, profile or history.`,
    '',
    ...gradeTable('Group', countBy(results, r => r.group)),
    ...gradeTable('Language', countBy(results, r => `${r.group} ${r.language}`)),
    ...gradeTable('Document type', countBy(results, r => r.docType)),
    ...gradeTable('Trait', new Map(['cross_lingual', 'table', 'two_facts', 'number', 'date', 'near_miss'].map(trait => [trait, results.filter(r => r.traits.includes(trait))]))),
    `Expected source in the context for ${results.filter(r => r.answerable && r.expected.inContext).length} of ${results.filter(r => r.answerable).length} answerable questions. Median latency ${Math.round(t.latencyMedianMs)} ms.`,
    `Cost: generation USD ${t.generationUsd.toFixed(4)}, judge USD ${t.judgeUsd.toFixed(4)}, total USD ${(t.generationUsd + t.judgeUsd).toFixed(4)} (query embeddings not counted, about USD 0.00001).`,
    '',
    '## Failures',
    '',
    '| Id | Language | Outcome | Grade | Stage | Expected source (best rank, drop reason) | Judge reason |',
    '|---|---|---|---|---|---|---|',
    ...failures.map(
      r =>
        `| ${r.id} | ${r.language} | ${r.outcome} | ${r.judge.grade} | ${r.stage} | ${r.answerable ? `${r.expected.inContext ? 'in context' : 'not in context'}${r.expected.bestRank !== null ? `, rank ${r.expected.bestRank}` : ''}${r.expected.bestRankDropReason ? `, ${r.expected.bestRankDropReason}` : ''}` : 'none'} | ${r.judge.reason.replace(/\|/gu, '/').replace(/\s+/gu, ' ')} |`
    ),
    ''
  ].join('\n');
}
