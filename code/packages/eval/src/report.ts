import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HitLanguageCounts, LatencySummary, QuestionResult, RunSummary } from './harness.ts';
import type { RunManifest } from './manifest.ts';
import { METRIC_NAMES } from './metrics.ts';
import type { Comparison } from './stats.ts';

// The report writer (architecture.md, Section 10.3): per-question results and summary tables in
// machine-readable form (JSON and CSV) for the zip, and Markdown tables for reading.

export function csvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  // An infinite value (a degenerate quantile of the comparison) is written as in the JSON files
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : Number.isNaN(value) ? '' : value > 0 ? 'Infinity' : '-Infinity') : String(value);
  return /[",\r\n]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;
}

// The sample of a comparison: questions in pairs, or under a one-language stratum (hu, en,
// other-language-only), where a pair keeps one question, questions in clusters of one question
export function comparisonSample(questions: number, clusters: number): string {
  if (questions === clusters) return `${questions} answerable question${questions === 1 ? '' : 's'} in ${clusters} cluster${clusters === 1 ? '' : 's'} of one question`;
  return `${questions} answerable questions in ${clusters} pairs`;
}

export function toCsv(header: readonly string[], rows: ReadonlyArray<readonly unknown[]>): string {
  return [header, ...rows].map(row => row.map(csvField).join(',')).join('\n') + '\n';
}

export function resultsCsv(results: readonly QuestionResult[]): string {
  const header = [
    'question',
    'set',
    'pair',
    'language',
    'kind',
    'split',
    'stratum',
    'other_language_only',
    'hit_language_budget',
    'hit_language_at5',
    ...METRIC_NAMES,
    'latency_ms',
    'bm25_ms',
    'dense_ms',
    'rerank_ms',
    'retrieval_ms',
    'best_similarity',
    'best_rerank_score',
    'unlocated_units',
    'translated_query',
    'translate_ms',
    'translate_error',
    'translate_served_by',
    'ranked_chunks',
    'context_chunks'
  ];
  const rows = results.map(r => [
    r.questionId,
    r.set,
    r.pairId,
    r.language,
    r.kind,
    r.split,
    r.languages?.stratum,
    r.languages?.otherLanguageOnly,
    r.languages ? (r.languages.hitLanguage.budget ?? 'none') : null,
    r.languages ? (r.languages.hitLanguage.at5 ?? 'none') : null,
    ...METRIC_NAMES.map(name => r.metrics?.[name] ?? null),
    r.latencyMs,
    r.timings?.bm25Ms,
    r.timings?.denseMs,
    r.timings?.rerankMs,
    r.timings?.retrievalMs,
    r.bestSimilarity,
    r.bestRerankScore,
    r.unlocatedUnits,
    r.crossLingual?.query,
    r.crossLingual?.translateMs,
    r.crossLingual?.error,
    r.crossLingual?.servedBy,
    r.rankedChunkIds.join(' '),
    r.contextChunkIds.join(' ')
  ]);
  return toCsv(header, rows);
}

const fixed = (value: number, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');
// An interval bound may be infinite when degenerate resamples decide the quantile (stats.ts)
const bound = (value: number) => (value === Number.POSITIVE_INFINITY ? '+inf' : value === Number.NEGATIVE_INFINITY ? '-inf' : fixed(value));

const hitCounts = (c: HitLanguageCounts) => `same language ${c.same}, other language ${c.other}, both ${c.both}, none ${c.none}`;
const latencyLine = (l: LatencySummary) => `median ${fixed(l.median, 0)} ms, interquartile range ${fixed(l.q1, 0)} to ${fixed(l.q3, 0)} ms, p95 ${fixed(l.p95, 0)} ms`;

export function summaryMarkdown(manifest: RunManifest, summary: RunSummary): string {
  const lines = [
    `# Run ${manifest.name}`,
    '',
    `Stage ${manifest.stage}. Chunk configuration ${manifest.configuration.chunk.name}, embedding ${manifest.configuration.embedding.name}, method ${manifest.configuration.retrieval.method}, reranking ${manifest.configuration.reranker ? manifest.configuration.reranker.name : 'off'}, k = ${manifest.configuration.retrieval.rrfK}, N = ${manifest.configuration.retrieval.candidates}, budget ${manifest.configuration.retrieval.contextBudget} tokens, context language rule ${manifest.configuration.retrieval.languagePreference ?? 'ranked_list'}. MRR is cut at rank 10 (MRR@10).`,
    `Question set ${manifest.questionSet.checksum.slice(0, 12)} (${summary.answerable} answerable, ${summary.refusal} refusal), snapshot ${manifest.snapshot.date} (${manifest.snapshot.checksum.slice(0, 12)}), code ${manifest.code.commit.slice(0, 12)}${manifest.code.dirty ? ' with uncommitted changes' : ''}.`,
    `Machine: ${manifest.machine.cpu}, ${manifest.machine.cpus} logical CPUs, ${manifest.machine.memoryGb} GB, ${manifest.machine.platform}, Node.js ${manifest.machine.node}.`,
    '',
    `| Questions | ${METRIC_NAMES.join(' | ')} |`,
    `|---|${METRIC_NAMES.map(() => '---').join('|')}|`,
    `| All (${summary.answerable}) | ${METRIC_NAMES.map(name => fixed(summary.means[name])).join(' | ')} |`,
    ...Object.entries(summary.byKind).map(([kind, entry]) => `| ${kind} (${entry!.count}) | ${METRIC_NAMES.map(name => fixed(entry!.means[name])).join(' | ')} |`),
    ...Object.entries(summary.byStratum ?? {}).map(([stratum, entry]) => `| ${stratum} (${entry!.count}) | ${METRIC_NAMES.map(name => fixed(entry!.means[name])).join(' | ')} |`),
    ...Object.entries(summary.byLanguage ?? {}).map(([language, entry]) => `| ${language} questions (${entry!.count}) | ${METRIC_NAMES.map(name => fixed(entry!.means[name])).join(' | ')} |`),
    '',
    ...(summary.hitLanguage
      ? [
          `Language of the hit relative to the question (complete groups retrieved, descriptive): in the context list ${hitCounts(summary.hitLanguage.budget)}; in the first five ranked chunks ${hitCounts(summary.hitLanguage.at5)}.`,
          ''
        ]
      : []),
    ...(manifest.configuration.retrieval.crossLingual
      ? [
          `Cross-lingual query of the chat on for questions in ${manifest.configuration.retrieval.crossLingual.from.join(' and ')}, translated by ${manifest.configuration.retrieval.crossLingual.translator.model}.${
            summary.identicalTranslations
              ? ` ${summary.identicalTranslations.identical} of the ${summary.identicalTranslations.translated} translations equalled the question, so ${summary.identicalTranslations.identical === 1 ? 'that question was' : 'those questions were'} retrieved by their own query alone.`
              : ''
          }`,
          ''
        ]
      : []),
    `Retrieval latency of the accuracy run: ${latencyLine(summary.latency)}.`,
    ...(summary.branchLatency
      ? [
          `Branch times of the question's own retrieval (one after the other: the BM25 search is synchronous and ends before the dense branch starts, and reranking follows both): BM25 ${latencyLine(summary.branchLatency.bm25)}; dense (query embedding and search) ${latencyLine(summary.branchLatency.dense)}; reranking ${latencyLine(summary.branchLatency.rerank)}${summary.branchLatency.translate ? `; translation ${latencyLine(summary.branchLatency.translate)}` : ''}.`
        ]
      : []),
    ''
  ];
  return lines.join('\n');
}

// One table per stage: the primary metric, the difference from the leader with its interval, the
// number of degenerate resamples behind the interval, the pair counts and the sign test, and
// whether the configuration is distinguished from the leader
export function comparisonMarkdown(metric: string, comparisons: readonly Comparison[]): string {
  const rows = comparisons.map(c =>
    c.leader
      ? `| ${c.id} (leader) | ${fixed(c.mean)} | | | | | |`
      : `| ${c.id} | ${fixed(c.mean)} | ${fixed(c.interval!.difference)} [${bound(c.interval!.lower)}, ${bound(c.interval!.upper)}] | ${c.interval!.degenerate} | ${c.better} / ${c.worse} / ${c.tied} | ${fixed(c.signP!)} | ${c.distinguished ? 'yes' : 'no'} |`
  );
  return [
    `| Configuration | ${metric} | Difference from leader [95% bootstrap-t interval] | Resamples with se* = 0 | Pairs better / worse / tied | Sign test p | Distinguished |`,
    '|---|---|---|---|---|---|---|',
    ...rows,
    ''
  ].join('\n');
}

// JSON of the comparison record in which an infinite interval bound (stats.ts: degenerate
// resamples may decide a quantile) is written as the string "Infinity" or "-Infinity" instead of
// the null JSON.stringify would write, and NaN as "NaN"
export function comparisonJson(record: unknown): string {
  return JSON.stringify(record, (_key, value: unknown) => (typeof value === 'number' && !Number.isFinite(value) ? (Number.isNaN(value) ? 'NaN' : value > 0 ? 'Infinity' : '-Infinity') : value), 2) + '\n';
}

export function comparisonCsv(comparisons: readonly Comparison[]): string {
  return toCsv(
    ['configuration', 'mean', 'leader', 'difference', 'lower', 'upper', 'interval_method', 'standard_error', 'degenerate_resamples', 'better', 'worse', 'tied', 'sign_p', 'distinguished'],
    comparisons.map(c => [c.id, c.mean, c.leader, c.interval?.difference, c.interval?.lower, c.interval?.upper, c.interval?.method, c.interval?.standardError, c.interval?.degenerate, c.better, c.worse, c.tied, c.signP, c.distinguished])
  );
}

// Writes the files of one run into its own directory: manifest, per-question results and summary
export function writeRunFiles(directory: string, manifest: RunManifest, results: readonly QuestionResult[], summary: RunSummary): string[] {
  mkdirSync(directory, { recursive: true });
  const files: Array<[string, string]> = [
    ['manifest.json', JSON.stringify(manifest, null, 2) + '\n'],
    ['results.json', JSON.stringify(results, null, 2) + '\n'],
    ['results.csv', resultsCsv(results)],
    ['summary.json', JSON.stringify(summary, null, 2) + '\n'],
    ['summary.md', summaryMarkdown(manifest, summary)]
  ];
  return files.map(([name, content]) => {
    const path = join(directory, name);
    writeFileSync(path, content, { flag: 'wx' });
    return path;
  });
}
