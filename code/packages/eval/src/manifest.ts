import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus, platform, release, totalmem, arch } from 'node:os';

// The run manifest (architecture.md, Section 10.2): what makes a run reproducible and comparable.
// It records the index build (chunk and embedding configuration), the retrieval method, reranking,
// the frozen k, the question-set checksum, the corpus snapshot, the code commit, the models with the
// upstream providers pinned and those that served the calls, the machine and the seed. Identical run
// results may be reused only when the complete manifest matches.

// JSON with the keys of every object sorted, so equal configurations hash equally
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export const configurationHash = (configuration: unknown) => sha256(canonicalJson(configuration));

export function fileChecksum(file: string): string {
  return sha256(readFileSync(file));
}

// The checksum of a snapshot: the sorted (name, SHA-256) list of its files
export function snapshotChecksum(files: ReadonlyArray<{ name: string; sha256: string }>): string {
  return sha256(canonicalJson([...files].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0)).map(f => [f.name, f.sha256])));
}

export interface CodeState {
  commit: string;
  // Uncommitted changes in the working tree when the run started
  dirty: boolean;
}

export function codeState(cwd: string, git: (args: string[]) => string = args => execFileSync('git', args, { cwd, encoding: 'utf8' })): CodeState {
  return { commit: git(['rev-parse', 'HEAD']).trim(), dirty: git(['status', '--porcelain']).trim().length > 0 };
}

export interface MachineInfo {
  cpu: string;
  cpus: number;
  memoryGb: number;
  platform: string;
  arch: string;
  node: string;
}

export function machineInfo(): MachineInfo {
  const list = cpus();
  return {
    cpu: list[0]?.model.trim() ?? 'unknown',
    cpus: list.length,
    memoryGb: Math.round(totalmem() / 2 ** 30),
    platform: `${platform()} ${release()}`,
    arch: arch(),
    node: process.versions.node
  };
}

export interface ModelRecord {
  name: string;
  model: string;
  endpoint: string;
  // The upstream provider the requests were pinned to, and the providers that served them
  provider: string;
  servedBy: string[];
}

// The chat's cross-lingual query as a run setting: the question languages it translates and the
// generator that translates them (the endpoints configured), with the endpoints that served the
// translations (each question's result names its own), which stay out of the hashes
export interface CrossLingualSetting {
  from: Array<'hu' | 'en'>;
  translator: { backend: string; model: string; provider: string };
  servedBy?: string[];
}

export interface RunManifest {
  name: string;
  stage: string;
  startedAt: string;
  configuration: {
    chunk: { name: string; [field: string]: unknown };
    embedding: ModelRecord & { [field: string]: unknown };
    reranker: (ModelRecord & { [field: string]: unknown }) | null;
    // crossLingual is present only when the run used the chat's cross-lingual query, so that the
    // hash of a run without it is unchanged; languagePreference is the context assembler's rule
    // (harness.ts), absent in the manifests of runs that used the ranked-list rule before it was
    // recorded
    retrieval: {
      method: string;
      candidates: number;
      rrfK: number;
      contextBudget: number;
      reranking: unknown;
      languagePreference?: 'ranked_list' | 'context';
      crossLingual?: CrossLingualSetting;
    };
  };
  configurationHashes: { chunk: string; embedding: string; reranker: string | null; retrieval: string; build: string };
  evidenceGate: false;
  questionSet: { checksum: string; questions: number };
  snapshot: { date: string; checksum: string };
  code: CodeState;
  machine: MachineInfo;
  seed: number;
}

export interface ManifestInput {
  name: string;
  stage: string;
  configuration: RunManifest['configuration'];
  questionSet: RunManifest['questionSet'];
  snapshot: RunManifest['snapshot'];
  code: CodeState;
  machine?: MachineInfo;
  seed: number;
  startedAt?: Date;
}

// The served-by lists are what happened, not what was configured, so they stay out of the hashes
const withoutServedBy = <T extends { servedBy?: unknown }>(record: T) => ({ ...record, servedBy: undefined });
const retrievalWithoutServedBy = (retrieval: RunManifest['configuration']['retrieval']) => ({ ...retrieval, crossLingual: retrieval.crossLingual && withoutServedBy(retrieval.crossLingual) });

export function buildManifest(input: ManifestInput): RunManifest {
  const { chunk, embedding, reranker, retrieval } = input.configuration;
  const hashes = {
    chunk: configurationHash(chunk),
    embedding: configurationHash(withoutServedBy(embedding)),
    reranker: reranker ? configurationHash(withoutServedBy(reranker)) : null,
    retrieval: configurationHash(retrievalWithoutServedBy(retrieval))
  };
  return {
    name: input.name,
    stage: input.stage,
    startedAt: (input.startedAt ?? new Date()).toISOString(),
    configuration: input.configuration,
    // An index build is one distinct (chunk configuration, embedding configuration) pair
    configurationHashes: { ...hashes, build: configurationHash([hashes.chunk, hashes.embedding]) },
    evidenceGate: false,
    questionSet: input.questionSet,
    snapshot: input.snapshot,
    code: input.code,
    machine: input.machine ?? machineInfo(),
    seed: input.seed
  };
}

// Two runs may share results only when everything but the time and the served-by lists matches
export function manifestsMatch(x: RunManifest, y: RunManifest): boolean {
  const comparable = (m: RunManifest) =>
    canonicalJson({
      ...m,
      name: undefined,
      startedAt: undefined,
      configuration: {
        ...m.configuration,
        embedding: withoutServedBy(m.configuration.embedding),
        reranker: m.configuration.reranker && withoutServedBy(m.configuration.reranker),
        retrieval: retrievalWithoutServedBy(m.configuration.retrieval)
      }
    });
  return comparable(x) === comparable(y);
}
