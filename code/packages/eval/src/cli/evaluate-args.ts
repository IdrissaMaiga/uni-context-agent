import { COMPOSITION } from '../composition.ts';
import { LATENCY_REPEATS } from '../latency.ts';
import type { MetricName } from '../metrics.ts';
import { COMPARISON_STRATA, DEFAULT_CODE_TAG, DEFAULT_K, DEFAULT_SEED, isMetricName, K_SWEEP, SPLITS, type ComparisonStratum, type Split } from '../runs.ts';
import { TOOL_CHOICE_REQUIRED } from '../tool-choice.ts';

// The arguments of the evaluation command (cli/evaluate.ts): one table of options per subcommand,
// every option named, unknown options refused, so that a run never silently takes a default it was
// not given.

export type Method = 'bm25' | 'dense' | 'hybrid';
const METHODS: readonly Method[] = ['bm25', 'dense', 'hybrid'];

export interface RunOptions {
  command: 'run';
  questions: string;
  chunk: string;
  embedding: string;
  method: Method;
  rerank: boolean;
  // Name of the reranker configuration; the active one, or the only one, when not given
  reranker?: string;
  k: number;
  split: Split;
  stage: string;
  name?: string;
  out?: string;
  seed: number;
  codeTag: string;
  // SHA-256 the question file must have; the run fails on any other
  expectChecksum?: string;
  // The chat's cross-lingual query: off, for English questions (the chat's default), or for both
  crossLingual: CrossLingualMode;
  // Another upstream provider for the query embeddings than the configuration pins (recorded in the manifest)
  embeddingProvider?: string;
}

export type CrossLingualMode = 'off' | 'en' | 'both';
const CROSS_LINGUAL_MODES: readonly CrossLingualMode[] = ['off', 'en', 'both'];

export interface SweepOptions {
  command: 'sweep';
  questions: string;
  // The development split; the sweep over all questions joins these runs with runs of the other
  // questions at the same k (evaluate merge, evaluation method, section 4)
  split: 'development';
  embedding: string;
  ks: number[];
  // The chunk configurations to sweep over; the five stage 1 configurations when not given
  chunks?: string[];
  out?: string;
  seed: number;
  codeTag: string;
  expectChecksum?: string;
}

export interface CompareOptions {
  command: 'compare';
  metric: MetricName;
  runs: string[];
  seed: number;
  // The simplicity order of the common base, covering every run; "+" joins runs of one place
  simplicity: string[];
  // JSON file of run name to median latency in ms from the dedicated latency session
  latency?: string;
  allowDevelopment: boolean;
  allowDirty: boolean;
  // The translation contrast: the runs differ only in the cross-lingual query
  translationContrast: boolean;
  // Restricts the results to one stratum before the decision rule (runs.ts, filterStratum)
  stratum?: ComparisonStratum;
  expectChecksum?: string;
  out?: string;
}

export interface CalibrateOptions {
  command: 'calibrate';
  // The directory of a run on all questions (or, in the earlier records, of a development run)
  run: string;
  // Writes the threshold into the configuration whose scale the gate reads
  write: boolean;
  out?: string;
}

export interface MergeOptions {
  command: 'merge';
  // The run of one configuration on the development split and its run on the evaluation split
  development: string;
  evaluation: string;
  stage: string;
  out: string;
}

export interface LatencyOptions {
  command: 'latency';
  // The run directories whose configurations are the arms of the session
  runs: string[];
  repeats: number;
  out?: string;
}

export interface RefusalCheckOptions {
  command: 'refusal-check';
  // The directory of a run on all questions with the production configuration
  run: string;
  // The frozen threshold of the run's scale; read from its configuration when not given
  threshold?: number;
  out?: string;
}

export interface BuildsOptions {
  command: 'builds';
  out: string;
}

export interface DescribeOptions {
  command: 'describe';
  questions: string;
  // The chunk configurations to measure; every one when not given
  chunks?: string[];
  // Without the database: the chunk measures are left out
  offline: boolean;
  sourceCap: number;
  out?: string;
}

export interface ToolChoiceOptions {
  command: 'tool-choice';
  questions: string;
  // JSON Lines of answer records with the tools each answer called
  traces: string;
  out?: string;
}

export type EvaluateOptions = RunOptions | SweepOptions | CompareOptions | CalibrateOptions | MergeOptions | LatencyOptions | RefusalCheckOptions | BuildsOptions | DescribeOptions | ToolChoiceOptions;

export const DEFAULT_BUILDS_FILE = 'docs/runs/builds.json';

export const USAGE = [
  'usage: pnpm --filter @rag/eval evaluate <subcommand> [options]',
  '  run --questions <jsonl> --split development|evaluation|all --chunk <name> --embedding <name> --method bm25|dense|hybrid',
  `      [--rerank] [--reranker <name>] [--k <int, default ${DEFAULT_K}>] [--stage <label>] [--name <label>] [--out <dir>]`,
  `      [--seed <int, default ${DEFAULT_SEED}>] [--code-tag <tag, default ${DEFAULT_CODE_TAG}>] [--expect-checksum <sha256>]`,
  '      [--cross-lingual off|en|both, default off: the chat\'s cross-lingual query for the questions in that language]',
  '      [--embedding-provider <name>: another upstream provider for the query embeddings, recorded in the manifest]',
  `  sweep --questions <jsonl> [--split development] [--embedding e5_large] [--k ${K_SWEEP.join(',')}] [--chunks <name>[,<name>...]]`,
  '      [--out <dir>] [--seed <int>] [--code-tag <tag>] [--expect-checksum <sha256>]',
  '      (the sweep reads the development split; evaluate merge joins its runs with those of the other questions)',
  '  compare --metric <name> --runs <dir>[,<dir>...] --simplicity <id>[+<id>...][,<id>...] [--latency <json>] [--seed <int>]',
  '      [--expect-checksum <sha256>] [--allow-development] [--allow-dirty] [--translation-contrast] [--out <dir>]',
  '      The runs must share the question file, the evaluation split, the snapshot, N, the context budget, k,',
  '      the code tag and the cross-lingual query, and come from a clean working tree; with --translation-contrast',
  '      they differ in the cross-lingual query and in nothing else of their configuration. The simplicity order places every run, simplest first;',
  '      runs joined by "+" share a place, and their tie is broken by the medians of the dedicated latency session',
  '      in the --latency file ({"<run>": <ms>, ...}), then by id; the latency of the accuracy run is never used.',
  `      [--stratum ${COMPARISON_STRATA.join('|')}]: the decision rule on the questions of one stratum only.`,
  '  calibrate --run <run dir on all questions> [--write] [--out <dir>]',
  '      The evidence threshold of the run\'s gate scale from its negatives (at most one in ten passes),',
  '      with false-accept and false-refuse rates; --write stores it in the embedding or reranker configuration.',
  '  merge --development <run dir> --evaluation <run dir> --out <dir> [--stage <label, default all-questions>]',
  '      One configuration on all questions: its development run and its evaluation run joined into one run',
  '      record, after a check that both share the question file, snapshot, build, configuration and code tag.',
  `  latency --runs <dir>,<dir>[,...] [--repeats <int, default ${LATENCY_REPEATS}>] [--out <dir>]`,
  '      The dedicated latency session: the arms interleaved, every query repeated, a cold call per arm apart;',
  '      writes latency-medians.json for compare --latency.',
  '  refusal-check --run <evaluation run dir> [--threshold <number>] [--out <dir>]',
  '      The gate decision at the frozen threshold: false accepts on the refusal questions, false refusals per',
  '      question and per pair (a pair counts as refused when both of its questions are refused).',
  `  builds [--out <json, default ${DEFAULT_BUILDS_FILE}>]`,
  '      Vector counts and sizes of every index build and the bytes of the BM25 files (read-only queries).',
  `  describe --questions <jsonl> [--chunks <name>[,<name>...]] [--offline] [--source-cap <int, default ${COMPOSITION.sourceCap}>] [--out <dir>]`,
  '      The descriptive measures of chapter 8.3.1; --offline leaves out the chunk measures, which need the database.',
  '  tool-choice --questions <jsonl> --traces <jsonl> [--out <dir>]',
  `      The tool choice of the personal-form questions against their expected tools (at least ${TOOL_CHOICE_REQUIRED} correct).`
].join('\n');

type Kind = 'value' | 'flag' | 'int' | 'list';

// Reads the options of one subcommand against its table of known options
function readOptions(rest: readonly string[], known: Readonly<Record<string, Kind>>): Record<string, string | boolean | number | string[]> {
  const out: Record<string, string | boolean | number | string[]> = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (!arg.startsWith('--')) throw new Error(`unexpected argument ${arg}`);
    const kind = known[arg];
    if (!kind) throw new Error(`unknown option ${arg}`);
    if (arg in out) throw new Error(`${arg} is given twice`);
    if (kind === 'flag') {
      out[arg] = true;
      continue;
    }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} takes a value`);
    i++;
    if (kind === 'int') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0) throw new Error(`${arg} takes a non-negative integer`);
      out[arg] = n;
    } else if (kind === 'list') {
      const items = value.split(',').map(item => item.trim()).filter(Boolean);
      if (items.length === 0) throw new Error(`${arg} takes a comma-separated list`);
      out[arg] = items;
    } else {
      out[arg] = value;
    }
  }
  return out;
}

const required = (options: Record<string, unknown>, name: string): string => {
  const value = options[name];
  if (typeof value !== 'string') throw new Error(`${name} is required`);
  return value;
};

function split(value: unknown): Split {
  if (value === undefined) throw new Error(`--split is required (${SPLITS.join(', ')})`);
  if (!(SPLITS as readonly unknown[]).includes(value)) throw new Error(`--split takes one of ${SPLITS.join(', ')}`);
  return value as Split;
}

function checksum(value: unknown): { expectChecksum?: string } {
  if (value === undefined) return {};
  if (typeof value !== 'string' || !/^[0-9a-fA-F]{64}$/u.test(value)) throw new Error('--expect-checksum takes a SHA-256 in hexadecimal');
  return { expectChecksum: value.toLowerCase() };
}

export function parseEvaluateArgs(argv: readonly string[]): EvaluateOptions {
  const [command, ...rest] = argv;
  switch (command) {
    case 'run': {
      const o = readOptions(rest, { '--questions': 'value', '--chunk': 'value', '--embedding': 'value', '--method': 'value', '--rerank': 'flag', '--reranker': 'value', '--k': 'int', '--split': 'value', '--stage': 'value', '--name': 'value', '--out': 'value', '--seed': 'int', '--code-tag': 'value', '--expect-checksum': 'value', '--cross-lingual': 'value', '--embedding-provider': 'value' });
      const method = required(o, '--method');
      const crossLingual = (o['--cross-lingual'] as string | undefined) ?? 'off';
      if (!(CROSS_LINGUAL_MODES as readonly string[]).includes(crossLingual)) throw new Error(`--cross-lingual takes one of ${CROSS_LINGUAL_MODES.join(', ')}`);
      if (!(METHODS as readonly string[]).includes(method)) throw new Error(`--method takes one of ${METHODS.join(', ')}`);
      const k = (o['--k'] as number | undefined) ?? DEFAULT_K;
      if (k < 1) throw new Error('--k takes a positive integer');
      return {
        command: 'run',
        questions: required(o, '--questions'),
        chunk: required(o, '--chunk'),
        embedding: required(o, '--embedding'),
        method: method as Method,
        rerank: o['--rerank'] === true,
        ...(typeof o['--reranker'] === 'string' && { reranker: o['--reranker'] }),
        k,
        // No default: a run states which questions it reads, so no run scores the evaluation split by accident
        split: split(o['--split']),
        stage: (o['--stage'] as string | undefined) ?? 'unstaged',
        ...(typeof o['--name'] === 'string' && { name: o['--name'] }),
        ...(typeof o['--out'] === 'string' && { out: o['--out'] }),
        seed: (o['--seed'] as number | undefined) ?? DEFAULT_SEED,
        codeTag: (o['--code-tag'] as string | undefined) ?? DEFAULT_CODE_TAG,
        ...checksum(o['--expect-checksum']),
        crossLingual: crossLingual as CrossLingualMode,
        ...(typeof o['--embedding-provider'] === 'string' && { embeddingProvider: o['--embedding-provider'] })
      };
    }
    case 'sweep': {
      const o = readOptions(rest, { '--questions': 'value', '--split': 'value', '--embedding': 'value', '--k': 'list', '--chunks': 'list', '--out': 'value', '--seed': 'int', '--code-tag': 'value', '--expect-checksum': 'value' });
      const ks = ((o['--k'] as string[] | undefined) ?? K_SWEEP.map(String)).map(Number);
      if (ks.some(k => !Number.isInteger(k) || k < 1) || new Set(ks).size !== ks.length) throw new Error('--k takes distinct positive integers');
      if (o['--split'] !== undefined && o['--split'] !== 'development') throw new Error('the k sweep reads the development split only; evaluate merge joins its runs with those of the other questions');
      return {
        command: 'sweep',
        questions: required(o, '--questions'),
        split: 'development',
        embedding: (o['--embedding'] as string | undefined) ?? 'e5_large',
        ks,
        ...(Array.isArray(o['--chunks']) && { chunks: o['--chunks'] as string[] }),
        ...(typeof o['--out'] === 'string' && { out: o['--out'] }),
        seed: (o['--seed'] as number | undefined) ?? DEFAULT_SEED,
        codeTag: (o['--code-tag'] as string | undefined) ?? DEFAULT_CODE_TAG,
        ...checksum(o['--expect-checksum'])
      };
    }
    case 'compare': {
      const o = readOptions(rest, {
        '--metric': 'value',
        '--runs': 'list',
        '--seed': 'int',
        '--simplicity': 'list',
        '--latency': 'value',
        '--allow-development': 'flag',
        '--allow-dirty': 'flag',
        '--translation-contrast': 'flag',
        '--stratum': 'value',
        '--expect-checksum': 'value',
        '--out': 'value'
      });
      const metric = required(o, '--metric');
      if (!isMetricName(metric)) throw new Error(`--metric takes a metric name, not "${metric}"`);
      const runs = o['--runs'];
      if (!Array.isArray(runs)) throw new Error('--runs is required');
      if (runs.length < 2) throw new Error('--runs needs at least two run directories');
      const simplicity = o['--simplicity'];
      if (!Array.isArray(simplicity)) throw new Error('--simplicity is required: the order of every run, simplest first');
      const stratum = o['--stratum'];
      if (stratum !== undefined && !(COMPARISON_STRATA as readonly unknown[]).includes(stratum)) throw new Error(`--stratum takes one of ${COMPARISON_STRATA.join(', ')}`);
      return {
        command: 'compare',
        metric,
        runs,
        seed: (o['--seed'] as number | undefined) ?? DEFAULT_SEED,
        simplicity,
        ...(typeof o['--latency'] === 'string' && { latency: o['--latency'] }),
        allowDevelopment: o['--allow-development'] === true,
        allowDirty: o['--allow-dirty'] === true,
        translationContrast: o['--translation-contrast'] === true,
        ...(stratum !== undefined && { stratum: stratum as ComparisonStratum }),
        ...checksum(o['--expect-checksum']),
        ...(typeof o['--out'] === 'string' && { out: o['--out'] })
      };
    }
    case 'calibrate': {
      const o = readOptions(rest, { '--run': 'value', '--write': 'flag', '--out': 'value' });
      return { command: 'calibrate', run: required(o, '--run'), write: o['--write'] === true, ...(typeof o['--out'] === 'string' && { out: o['--out'] }) };
    }
    case 'merge': {
      const o = readOptions(rest, { '--development': 'value', '--evaluation': 'value', '--stage': 'value', '--out': 'value' });
      return {
        command: 'merge',
        development: required(o, '--development'),
        evaluation: required(o, '--evaluation'),
        stage: (o['--stage'] as string | undefined) ?? 'all-questions',
        out: required(o, '--out')
      };
    }
    case 'latency': {
      const o = readOptions(rest, { '--runs': 'list', '--repeats': 'int', '--out': 'value' });
      const runs = o['--runs'];
      if (!Array.isArray(runs)) throw new Error('--runs is required');
      const repeats = (o['--repeats'] as number | undefined) ?? LATENCY_REPEATS;
      if (repeats < 1) throw new Error('--repeats takes a positive integer');
      return { command: 'latency', runs, repeats, ...(typeof o['--out'] === 'string' && { out: o['--out'] }) };
    }
    case 'refusal-check': {
      const o = readOptions(rest, { '--run': 'value', '--threshold': 'value', '--out': 'value' });
      const threshold = o['--threshold'] === undefined ? undefined : Number(o['--threshold']);
      if (threshold !== undefined && !Number.isFinite(threshold)) throw new Error('--threshold takes a number');
      return { command: 'refusal-check', run: required(o, '--run'), ...(threshold !== undefined && { threshold }), ...(typeof o['--out'] === 'string' && { out: o['--out'] }) };
    }
    case 'builds': {
      const o = readOptions(rest, { '--out': 'value' });
      return { command: 'builds', out: (o['--out'] as string | undefined) ?? DEFAULT_BUILDS_FILE };
    }
    case 'describe': {
      const o = readOptions(rest, { '--questions': 'value', '--chunks': 'list', '--offline': 'flag', '--source-cap': 'int', '--out': 'value' });
      const sourceCap = (o['--source-cap'] as number | undefined) ?? COMPOSITION.sourceCap;
      if (sourceCap < 1) throw new Error('--source-cap takes a positive integer');
      if (o['--offline'] === true && o['--chunks'] !== undefined) throw new Error('--chunks needs the database, so it cannot be given with --offline');
      return {
        command: 'describe',
        questions: required(o, '--questions'),
        ...(Array.isArray(o['--chunks']) && { chunks: o['--chunks'] as string[] }),
        offline: o['--offline'] === true,
        sourceCap,
        ...(typeof o['--out'] === 'string' && { out: o['--out'] })
      };
    }
    case 'tool-choice': {
      const o = readOptions(rest, { '--questions': 'value', '--traces': 'value', '--out': 'value' });
      return { command: 'tool-choice', questions: required(o, '--questions'), traces: required(o, '--traces'), ...(typeof o['--out'] === 'string' && { out: o['--out'] }) };
    }
    default:
      throw new Error(`${command ? `unknown subcommand ${command}` : 'no subcommand given'}\n${USAGE}`);
  }
}
