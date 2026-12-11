import { describe, expect, it } from 'vitest';
import { DOC_HU, DUMP, question } from './__fixtures__/questions.ts';
import type { QuestionResult } from './harness.ts';
import { configurationHash, manifestsMatch } from './manifest.ts';
import type { QuestionMetrics } from './metrics.ts';
import { documentTextsFromDump } from './questions.ts';
import {
  checkBuild,
  checkChecksum,
  checkComparable,
  chooseK,
  evaluationManifest,
  filterStratum,
  frozenVersionIds,
  parseLatencyFile,
  resolveSplit,
  runDirectory,
  runName,
  runSummaryLine,
  scoresFromRuns,
  selectSplit,
  simplicityCandidates,
  sweepMarkdown,
  sweepTable,
  tagCommit,
  translationSetting,
  type EvaluationManifestInput,
  type RunSummaryWithUsage
} from './runs.ts';
import { selectConfiguration } from './stats.ts';

const metrics = (value: number): QuestionMetrics => ({ 'recall@1': value, 'recall@3': value, 'recall@5': value, 'recall@10': value, 'mrr@10': value, 'ndcg@10': value, 'recall@budget': value });

function result(questionId: string, pairId: string | null, value: number | null): QuestionResult {
  return {
    questionId,
    set: value === null ? 'refusal' : 'answerable',
    pairId,
    language: questionId.endsWith('-en') ? 'en' : 'hu',
    kind: 'deadlines',
    split: 'development',
    metrics: value === null ? null : metrics(value),
    rankedChunkIds: [],
    contextChunkIds: [],
    latencyMs: 100,
    bestSimilarity: 0.8,
    bestRerankScore: null,
    unlocatedUnits: 0,
    languages: null
  };
}

const manifestInput = (overrides: Partial<EvaluationManifestInput> = {}): EvaluationManifestInput => ({
  name: 'structure-512-64-e5_large-hybrid',
  stage: 'dry-run',
  chunk: { name: 'structure-512-64', strategy: 'structure', size: 512, overlap: 64, tokeniser: 'xlm-r', bm25Generation: 1 },
  embedding: { name: 'e5_large', model: 'intfloat/multilingual-e5-large', endpoint: 'https://openrouter.ai/api/v1', provider: 'DeepInfra', servedBy: ['DeepInfra'], dimensions: 1024, passagePrefix: 'passage: ', queryPrefix: 'query: ', maxInputTokens: 512 },
  reranker: null,
  retrieval: { method: 'hybrid', candidates: 30, rrfK: 10, contextBudget: 3000, reranking: false, languagePreference: 'context' },
  questionSet: { checksum: 'f'.repeat(64), questions: 14, file: 'docs/questions/pilot-2026-10-15.jsonl', split: 'development' },
  snapshot: { date: '2026-10-15', checksum: '9c5e'.padEnd(64, '0'), dumps: [{ path: 'corpus/dump/snapshot-2026-10-12.jsonl', sha256: '52f3'.padEnd(64, '0') }] },
  code: { commit: '5e7f138'.padEnd(40, '0'), dirty: false },
  codeTag: { name: 'eval-code-2026-10-19', commit: '5e7f138'.padEnd(40, '0') },
  machine: { cpu: 'test', cpus: 1, memoryGb: 1, platform: 'test', arch: 'x64', node: '24' },
  seed: 20261015,
  startedAt: new Date('2026-10-19T14:00:00Z'),
  unlocated: [],
  ...overrides
});

describe('run naming', () => {
  it('names a run after its build, method and reranking, under docs/runs/<stage>', () => {
    expect(runName('fixed-256-64', 'e5_large', 'bm25', false)).toBe('fixed-256-64-e5_large-bm25');
    expect(runName('fixed-256-64', 'e5_large', 'hybrid', true)).toBe('fixed-256-64-e5_large-hybrid-rerank');
    expect(runDirectory('dry-run-2026-10-19', 'fixed-256-64-e5_large-bm25')).toBe('docs/runs/dry-run-2026-10-19/fixed-256-64-e5_large-bm25');
    expect(() => runDirectory('../x', 'a')).toThrow(/cannot name/);
  });

  it('selects a split, keeping every question for "all"', () => {
    const questions = [{ split: 'development' as const }, { split: 'evaluation' as const }, {}];
    expect(selectSplit(questions, 'development')).toEqual([{ split: 'development' }]);
    expect(selectSplit(questions, 'all')).toHaveLength(3);
  });

  it('reads the commit of a tag and gives null without one', () => {
    expect(tagCommit('.', 'eval-code', () => `${'a'.repeat(40)}\n`)).toBe('a'.repeat(40));
    expect(
      tagCommit('.', 'missing', () => {
        throw new Error('not found');
      })
    ).toBeNull();
    expect(tagCommit('.', 'odd', () => 'garbage')).toBeNull();
  });
});

describe('evaluation manifest', () => {
  it('carries the build with its BM25 generation, the code tag, the question file and the unlocated units', () => {
    const manifest = evaluationManifest(manifestInput({ unlocated: [{ questionId: 'SQ1-hu', document: 'd'.repeat(64), block: 3, text: 'x', reason: 'text not found' }] }));
    expect(manifest.configuration.chunk).toMatchObject({ name: 'structure-512-64', bm25Generation: 1 });
    expect(manifest.configuration.retrieval).toEqual({ method: 'hybrid', candidates: 30, rrfK: 10, contextBudget: 3000, reranking: false, languagePreference: 'context' });
    expect(manifest.codeTag).toEqual({ name: 'eval-code-2026-10-19', commit: '5e7f138'.padEnd(40, '0') });
    expect(manifest.questionSet).toMatchObject({ file: 'docs/questions/pilot-2026-10-15.jsonl', split: 'development', questions: 14 });
    expect(manifest.snapshot.dumps).toHaveLength(1);
    expect(manifest.unlocated).toHaveLength(1);
    expect(manifest.evidenceGate).toBe(false);
    expect(manifest.startedAt).toBe('2026-10-19T14:00:00.000Z');
  });

  it('matches two runs of one configuration whatever provider served them, and not two of different k', () => {
    const base = evaluationManifest(manifestInput());
    const again = evaluationManifest(manifestInput({ name: 'again', startedAt: new Date(), embedding: { ...manifestInput().embedding, servedBy: ['Other'] } }));
    expect(manifestsMatch(base, again)).toBe(true);
    expect(base.configurationHashes).toEqual(again.configurationHashes);
    const otherK = evaluationManifest(manifestInput({ retrieval: { ...manifestInput().retrieval, rrfK: 60 } }));
    expect(manifestsMatch(base, otherK)).toBe(false);
    const otherGeneration = evaluationManifest(manifestInput({ chunk: { ...manifestInput().chunk, bm25Generation: 2 } }));
    expect(otherGeneration.configurationHashes.build).not.toBe(base.configurationHashes.build);
  });

  it('prints one line per run', () => {
    const summary: RunSummaryWithUsage = {
      answerable: 10,
      refusal: 4,
      means: metrics(0.75),
      byKind: {},
      byStratum: {},
      byLanguage: {},
      hitLanguage: null,
      branchLatency: null,
      identicalTranslations: null,
      latency: { median: 812.4, q1: 700, q3: 900, p95: 1200 },
      usage: { startedAt: 's', finishedAt: 'f', seconds: 12.3, queryEmbedding: { requests: 14, tokens: 300, usd: 0.000003, servedBy: ['DeepInfra'] }, rerankServedBy: [], rerankRetries: [] }
    };
    const line = runSummaryLine('x', summary, { unlocated: 0, directory: 'docs/runs/d/x', runId: 'r1' });
    expect(line).toBe('run x: 10 answerable, 4 refusal, Recall@budget 0.750, Recall@5 0.750, MRR@10 0.750, nDCG@10 0.750, median latency 812 ms, 0 unlocated units, 14 query embeddings (300 tokens, USD 0.0000030, served by DeepInfra), 12.3 s, files in docs/runs/d/x, run r1');
    const retried = { ...summary, usage: { ...summary.usage, rerankRetries: [{ questionId: 'SQ1-hu', attempt: 1, reason: '429' }] } };
    expect(runSummaryLine('x', retried, { unlocated: 0, directory: 'd', runId: null })).toContain('served by DeepInfra), 1 reranker retries, 12.3 s');
  });

  it('records the units found outside their recorded block', () => {
    const relocated = [{ questionId: 'SQ1-hu', document: 'd'.repeat(64), block: 3, foundInBlock: 4, text: 'x' }];
    expect(evaluationManifest(manifestInput({ relocated })).relocated).toEqual(relocated);
    expect(evaluationManifest(manifestInput()).relocated).toEqual([]);
  });
});

describe('k sweep', () => {
  const chunks = ['a', 'b'];

  it('tabulates the mean across the chunk configurations per k and chooses the highest, ties to 10', () => {
    const rows = sweepTable(
      [
        { k: 5, chunk: 'a', value: 0.6 },
        { k: 5, chunk: 'b', value: 0.8 },
        { k: 10, chunk: 'a', value: 0.7 },
        { k: 10, chunk: 'b', value: 0.7 },
        { k: 60, chunk: 'a', value: 0.5 },
        { k: 60, chunk: 'b', value: 0.9 }
      ],
      chunks
    );
    expect(rows.map(row => [row.k, row.mean])).toEqual([
      [5, 0.7],
      [10, 0.7],
      [60, 0.7]
    ]);
    expect(chooseK(rows)).toBe(10);
    expect(chooseK(rows.filter(row => row.k !== 10))).toBe(5);
    expect(chooseK([{ k: 5, mean: 0.9 }, { k: 10, mean: 0.8 }, { k: 20, mean: 0.95 }])).toBe(20);
    expect(() => sweepTable([{ k: 5, chunk: 'a', value: 1 }], chunks)).toThrow(/no value for k = 5 and b/);
    expect(() => chooseK([])).toThrow(/no rows/);
  });

  it('writes the sweep table with the chosen k marked', () => {
    const rows = sweepTable([{ k: 5, chunk: 'a', value: 0.5 }, { k: 5, chunk: 'b', value: 1 }, { k: 10, chunk: 'a', value: 0.5 }, { k: 10, chunk: 'b', value: 1 }], chunks);
    const lines = sweepMarkdown(rows, chunks, 10).split('\n');
    expect(lines[0]).toBe('| k | a | b | Mean Recall@budget |');
    expect(lines[2]).toBe('| 5 | 0.500 | 1.000 | 0.750 |');
    expect(lines[3]).toBe('| 10 (chosen) | 0.500 | 1.000 | 0.750 |');
  });
});

describe('comparison input', () => {
  const hybrid = { id: 'structure-512-64-e5_large-hybrid', results: [result('SQ1-hu', 'SQ1', 1), result('SQ1-en', 'SQ1', 0.5), result('RC1', null, null)] };
  const fixed = { id: 'fixed-384-0-e5_large-hybrid', results: [result('SQ1-en', 'SQ1', 1), result('SQ1-hu', 'SQ1', 1), result('RC1', null, null)] };

  it('pairs the answerable results by question with the cross-lingual pair as the cluster', () => {
    const scores = scoresFromRuns([hybrid, fixed], 'recall@budget');
    expect(scores[0]!.values).toEqual([
      { questionId: 'SQ1-hu', cluster: 'SQ1', value: 1 },
      { questionId: 'SQ1-en', cluster: 'SQ1', value: 0.5 }
    ]);
    expect(scores[1]!.values).toHaveLength(2);
    expect(() => scoresFromRuns([hybrid, { id: 'short', results: hybrid.results.slice(1) }], 'mrr@10')).toThrow(/same questions/);
    expect(() => scoresFromRuns([hybrid, { ...fixed, id: hybrid.id }], 'mrr@10')).toThrow(/same name/);
  });

  it('places every run in the simplicity order by name or by prefix, and never reads the accuracy run latency', () => {
    const semantic = 'semantic-512-e5_large-hybrid';
    const runs = [{ id: hybrid.id }, { id: fixed.id }, { id: semantic }];
    expect(simplicityCandidates(['fixed-384-0', hybrid.id, 'semantic-512'], runs)).toEqual([
      { id: hybrid.id, simplicity: 1, latencyMs: null },
      { id: fixed.id, simplicity: 0, latencyMs: null },
      { id: semantic, simplicity: 2, latencyMs: null }
    ]);
    expect(() => simplicityCandidates(['fixed-384-0', hybrid.id], runs)).toThrow(/does not place semantic-512-e5_large-hybrid; it must cover every run/);
    expect(() => simplicityCandidates(['bge_m3'], runs)).toThrow(/matches 0 runs/);
    expect(() => simplicityCandidates(['e5_large'], runs)).toThrow(/matches 0 runs/);
    expect(() => simplicityCandidates(['fixed-384-0', fixed.id], runs)).toThrow(/twice/);
  });

  it('takes an exact name before a prefix, so a run is named beside its reranked twin', () => {
    const runs = [{ id: 'c-e5_large-bm25' }, { id: 'c-e5_large-bm25-rerank' }];
    expect(simplicityCandidates(['c-e5_large-bm25', 'c-e5_large-bm25-rerank'], runs)).toEqual([
      { id: 'c-e5_large-bm25', simplicity: 0, latencyMs: null },
      { id: 'c-e5_large-bm25-rerank', simplicity: 1, latencyMs: null }
    ]);
    expect(() => simplicityCandidates(['c-e5_large', 'c-e5_large-bm25'], runs)).toThrow(/matches 2 runs/);
  });

  it('breaks a shared place by the latency of the dedicated session, which it then requires', () => {
    const runs = [{ id: 'e5_large-dense' }, { id: 'e5_large-hybrid' }, { id: 'bge_m3-dense' }];
    const order = ['e5_large-dense+e5_large-hybrid', 'bge_m3'];
    expect(() => simplicityCandidates(order, runs)).toThrow(/e5_large-dense shares its place .* --latency/);
    expect(() => simplicityCandidates(order, runs, new Map([['e5_large-dense', 300]]))).toThrow(/e5_large-hybrid shares its place/);
    const latency = parseLatencyFile('{"e5_large-dense": 300, "e5_large-hybrid": 420}');
    const candidates = simplicityCandidates(order, runs, latency);
    expect(candidates).toEqual([
      { id: 'e5_large-dense', simplicity: 0, latencyMs: 300 },
      { id: 'e5_large-hybrid', simplicity: 0, latencyMs: 420 },
      { id: 'bge_m3-dense', simplicity: 1, latencyMs: null }
    ]);
    const undistinguished = (id: string, leader = false) => ({ id, mean: 0.8, leader, interval: null, signP: null, distinguished: false, better: 0, worse: 0, tied: 0 });
    expect(selectConfiguration([undistinguished('e5_large-hybrid', true), undistinguished('e5_large-dense'), undistinguished('bge_m3-dense')], candidates)).toBe('e5_large-dense');
    expect(() => parseLatencyFile('[1]')).toThrow(/JSON object/);
    expect(() => parseLatencyFile('{"a": "fast"}')).toThrow(/latency of a/);
  });
});

describe('run guards', () => {
  const texts = documentTextsFromDump(DUMP);
  const missing = { units: [{ document: DOC_HU, block: 2, text: 'Nincs ilyen mondat.' }] };

  it('refuses an evaluation question with an unlocated unit, and reports one of the development split', () => {
    const set = [
      question({ split: 'development' }),
      question({ id: 'SQ3-en', language: 'en', split: 'development', groups: [missing] }),
      question({ id: 'SQ4-hu', pairId: 'SQ4', split: 'evaluation', groups: [missing, ...question().groups] }),
      question({ id: 'SQ4-en', pairId: 'SQ4', language: 'en', split: 'evaluation' })
    ];
    const development = resolveSplit(set, 'development', texts);
    expect(development.questions.map(q => q.id)).toEqual(['SQ3-hu', 'SQ3-en']);
    expect(development.unlocated).toEqual([{ questionId: 'SQ3-en', document: DOC_HU, block: 2, text: 'Nincs ilyen mondat.', reason: 'text not found in the normalised document text' }]);
    expect(() => resolveSplit(set, 'evaluation', texts)).toThrow(/evaluation split have unlocated units \(SQ4-hu\)/);
    expect(() => resolveSplit(set, 'all', texts)).toThrow(/SQ4-hu/);
    expect(() => resolveSplit(set.slice(0, 2), 'evaluation', texts)).toThrow(/no question of the evaluation split/);
    expect(resolveSplit(set.slice(3), 'evaluation', texts).relocated).toEqual([]);
  });

  it('checks the question file against the expected checksum', () => {
    expect(() => checkChecksum('q.jsonl', 'a'.repeat(64), undefined)).not.toThrow();
    expect(() => checkChecksum('q.jsonl', 'a'.repeat(64), 'A'.repeat(64))).not.toThrow();
    expect(() => checkChecksum('q.jsonl', 'a'.repeat(64), 'b'.repeat(64))).toThrow(/q.jsonl has checksum a+, not the expected b+/);
  });

  it('refuses a frozen document the dense search does not read', () => {
    const document = (status: string, currentVersionId: string | null = 'v1') => ({ title: 'HKR', status, currentVersionId });
    expect(frozenVersionIds([document('active'), document('missing', 'v2')])).toEqual(['v1', 'v2']);
    expect(() => frozenVersionIds([])).toThrow(/register-snapshot/);
    expect(() => frozenVersionIds([document('active'), document('excluded')])).toThrow(/1 document of the frozen corpus cannot be searched by the dense branch: HKR \(status excluded\)/);
    expect(() => frozenVersionIds([document('pending_review'), document('active', null)])).toThrow(/2 documents .* HKR \(status pending_review\); HKR \(no current version\)/);
  });
});

describe('comparability', () => {
  const run = (id: string, overrides: Partial<EvaluationManifestInput> = {}) => ({ id, manifest: evaluationManifest(manifestInput({ name: id, questionSet: { ...manifestInput().questionSet, split: 'evaluation' }, ...overrides })) });
  const base = manifestInput();

  it('admits runs of one question file, evaluation split, snapshot, N, budget, k and code tag from a clean tree', () => {
    expect(() => checkComparable([run('a'), run('b', { embedding: { ...base.embedding, name: 'bge_m3' } })], { expectChecksum: 'f'.repeat(64) })).not.toThrow();
  });

  it('refuses runs that differ in any fixed condition', () => {
    const cases: Array<[Partial<EvaluationManifestInput>, RegExp]> = [
      [{ questionSet: { ...base.questionSet, split: 'evaluation', checksum: 'e'.repeat(64) } }, /question-set checksum/],
      [{ snapshot: { ...base.snapshot, checksum: 'e'.repeat(64) } }, /snapshot checksum/],
      [{ retrieval: { ...base.retrieval, rrfK: 60 } }, /fusion constant k/],
      [{ codeTag: { name: 'eval-code-2026-11-02', commit: null } }, /code tag/]
    ];
    for (const [overrides, error] of cases) expect(() => checkComparable([run('a'), run('b', overrides)])).toThrow(error);
    expect(() => checkComparable([run('a'), run('b', { retrieval: { ...base.retrieval, candidates: 20 } })])).toThrow(/N = 20 .* not the evaluation method's 30 and 3000/);
    expect(() => checkComparable([run('a'), run('b', { retrieval: { ...base.retrieval, contextBudget: 4000 } })])).toThrow(/budget of 4000/);
    expect(() => checkComparable([run('a'), run('b')], { expectChecksum: 'e'.repeat(64) })).toThrow(/not the expected/);
  });

  it('reads all questions or the evaluation split, and development runs only when admitted', () => {
    const development = (id: string) => run(id, { questionSet: { ...base.questionSet, split: 'development' } });
    expect(() => checkComparable([development('a'), development('b')])).toThrow(/development split alone; .*--allow-development/);
    expect(() => checkComparable([development('a'), development('b')], { allowDevelopment: true })).not.toThrow();
    expect(() => checkComparable([run('a'), development('b')], { allowDevelopment: true })).toThrow(/differ in the split/);
    expect(() => checkComparable([run('a'), run('b', { questionSet: { ...base.questionSet, split: 'all' } })])).toThrow(/differ in the split/);
    const all = (id: string) => run(id, { questionSet: { ...base.questionSet, split: 'all' } });
    expect(() => checkComparable([all('a'), all('b')])).not.toThrow();
  });

  it('compares runs that differ in the cross-lingual query only in the declared translation contrast', () => {
    const translated = (id: string, overrides: Partial<EvaluationManifestInput> = {}) =>
      run(id, { ...overrides, retrieval: { ...base.retrieval, ...overrides.retrieval, crossLingual: { from: ['en'], translator: { backend: 'openrouter', model: 'z-ai/glm-5.3-flash', provider: 'near-ai/fp8' } } } });
    expect(() => checkComparable([run('a'), translated('b')])).toThrow(/differ in the cross-lingual query \(off; en by z-ai\/glm-5.3-flash/);
    expect(() => checkComparable([run('a'), translated('b')], { translationContrast: true })).not.toThrow();
    expect(() => checkComparable([translated('a'), translated('b')])).not.toThrow();
    expect(() => checkComparable([run('a'), run('b')], { translationContrast: true })).toThrow(/each use a different cross-lingual setting/);
    expect(() => checkComparable([run('a'), translated('b', { embedding: { ...base.embedding, name: 'bge_m3' } })], { translationContrast: true })).toThrow(/differ in more than the cross-lingual query/);
    expect(() => checkComparable([run('a'), translated('b', { retrieval: { ...base.retrieval, method: 'dense' } })], { translationContrast: true })).toThrow(/differ in more than the cross-lingual query/);
    expect(translationSetting(translated('x').manifest)).toBe('en by z-ai/glm-5.3-flash (near-ai/fp8)');
    // A run without the setting keeps the hash it had before the setting existed
    expect(run('x').manifest.configurationHashes.retrieval).toBe(configurationHash(base.retrieval));
  });

  it('refuses a run from a working tree with uncommitted changes unless admitted', () => {
    const dirty = run('b', { code: { commit: base.code.commit, dirty: true } });
    expect(() => checkComparable([run('a'), dirty])).toThrow(/b ran from a working tree with uncommitted changes/);
    expect(() => checkComparable([run('a'), dirty], { allowDirty: true })).not.toThrow();
  });

  it("refuses a run whose context was not assembled with the chat's language rule", () => {
    const { languagePreference: _rule, ...older } = base.retrieval;
    expect(() => checkComparable([run('a'), run('b', { retrieval: older })])).toThrow(/b assembled its context with the ranked_list language rule, not the chat's context rule/);
    expect(() => checkComparable([run('a'), run('b', { retrieval: { ...base.retrieval, languagePreference: 'ranked_list' } })])).toThrow(/ranked_list language rule/);
  });

  it('keeps the endpoints that served the translations out of the hashes and the match', () => {
    const setting = { from: ['en' as const], translator: { backend: 'openrouter', model: 'z-ai/glm-5.3-flash', provider: 'near-ai/fp8' } };
    const one = run('a', { retrieval: { ...base.retrieval, crossLingual: { ...setting, servedBy: ['near-ai/fp8'] } } }).manifest;
    const other = run('a', { retrieval: { ...base.retrieval, crossLingual: { ...setting, servedBy: ['inceptron/fp8'] } } }).manifest;
    expect(one.configurationHashes.retrieval).toBe(other.configurationHashes.retrieval);
    expect(manifestsMatch(one, other)).toBe(true);
  });
});

describe('index build check', () => {
  const build = { chunk: 'structure-512-64', embedding: 'e5_large', generation: 1, bm25ChunkIds: ['c1', 'c2'], storedChunkIds: ['c2', 'c1'], vectors: 2 };

  it('admits a build whose BM25 file, chunk table and vector table hold the same chunks of the frozen corpus', () => {
    expect(() => checkBuild(build)).not.toThrow();
  });

  it('refuses a build in which any of the three disagrees', () => {
    expect(() => checkBuild({ ...build, storedChunkIds: ['c1'], vectors: 1 })).toThrow(/1 chunks of the BM25 file of structure-512-64 \(BM25 generation 1\) with e5_large are not in the chunk table \(c2\)/);
    expect(() => checkBuild({ ...build, storedChunkIds: ['c1', 'c2', 'c3'], vectors: 3 })).toThrow(/1 stored chunks of the frozen corpus are not in the BM25 file/);
    expect(() => checkBuild({ ...build, vectors: 1 })).toThrow(/holds 1 vectors over the frozen corpus, not one for each of its 2 chunks/);
    expect(() => checkBuild({ ...build, vectors: 3 })).toThrow(/holds 3 vectors/);
  });
});

describe('comparison by stratum', () => {
  const recorded = (questionId: string, pairId: string, stratum: 'both-language' | 'one-language', otherLanguageOnly = false): QuestionResult => ({
    ...result(questionId, pairId, 1),
    languages: { stratum, otherLanguageOnly, hitLanguage: { budget: 'same', at5: 'same' } }
  });
  const run = {
    id: 'r',
    results: [recorded('SQ1-hu', 'SQ1', 'one-language'), recorded('SQ1-en', 'SQ1', 'one-language', true), recorded('SQ3-hu', 'SQ3', 'both-language'), recorded('SQ3-en', 'SQ3', 'both-language'), result('RC1', null, null)]
  };
  const ids = (stratum: Parameters<typeof filterStratum>[1]) => filterStratum(run, stratum).results.map(r => r.questionId);

  it('keeps the answerable results of the stratum, by answer language or by question language', () => {
    expect(ids('both-language')).toEqual(['SQ3-hu', 'SQ3-en']);
    expect(ids('one-language')).toEqual(['SQ1-hu', 'SQ1-en']);
    expect(ids('other-language-only')).toEqual(['SQ1-en']);
    expect(ids('hu')).toEqual(['SQ1-hu', 'SQ3-hu']);
    expect(ids('en')).toEqual(['SQ1-en', 'SQ3-en']);
    // The pair stays the cluster, though it holds one question in the language strata
    expect(scoresFromRuns([filterStratum(run, 'en')], 'recall@budget')[0]!.values.map(v => v.cluster)).toEqual(['SQ1', 'SQ3']);
  });

  it('refuses a stratum the run cannot be restricted to', () => {
    const unrecorded = { id: 'old', results: [result('SQ1-hu', 'SQ1', 1)] };
    expect(() => filterStratum(unrecorded, 'both-language')).toThrow(/records no language stratum/);
    expect(filterStratum(unrecorded, 'hu').results).toHaveLength(1);
    expect(() => filterStratum(unrecorded, 'en')).toThrow(/no answerable question in the stratum en/);
  });

  it('refuses a metric the run did not record', () => {
    const old = { id: 'old', results: [{ ...result('SQ1-hu', 'SQ1', 1), metrics: { ...metrics(1), 'mrr@10': undefined } as unknown as QuestionMetrics }] };
    expect(() => scoresFromRuns([old], 'mrr@10')).toThrow(/SQ1-hu of old has no mrr@10/);
  });
});
