import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBm25Index, MVP_RETRIEVAL, type DenseSearcher } from '@rag/retrieval';
import { matchesFilters, type ChunkFilterRecord } from '@rag/shared';
import { describe, expect, it } from 'vitest';
import { DOC_EN, DOC_HU, DUMP, question } from './__fixtures__/questions.ts';
import { gapIsBlankIn, retrievalSystem, runEvaluation, summarise, type ContextChunkWithHash, type RerankRetry, type SystemUnderTest, type TranslationRetry } from './harness.ts';
import { buildManifest, canonicalJson, codeState, configurationHash, manifestsMatch, snapshotChecksum, type RunManifest } from './manifest.ts';
import { documentTextsFromDump, resolveQuestion } from './questions.ts';
import { comparisonCsv, comparisonJson, comparisonMarkdown, comparisonSample, csvField, resultsCsv, summaryMarkdown, writeRunFiles } from './report.ts';
import { compareWithLeader, type Comparison } from './stats.ts';

const texts = documentTextsFromDump(DUMP);
const hu = texts.get(DOC_HU)!;
const en = texts.get(DOC_EN)!;

// Chunks of the two fixture documents: the Hungarian paragraph is cut in two inside the marked
// sentence, with no overlap, as a fixed-size level may cut it
const cutAt = hu.offsets[1]! + 40;
const filterRecord = (language: 'hu' | 'en', documentVersionId: string): ChunkFilterRecord => ({
  programmes: [],
  documentType: 'regulation',
  validFrom: '2026-09-01',
  validTo: null,
  language,
  tags: [],
  documentVersionId
});
const chunks: Array<ContextChunkWithHash & { filters: ChunkFilterRecord; vector: number[] }> = [
  { id: 'hu-1', start: hu.offsets[1]!, end: cutAt, doc: hu, hash: DOC_HU, language: 'hu' as const, vector: [1, 0] },
  { id: 'hu-2', start: cutAt + 1, end: hu.text.length, doc: hu, hash: DOC_HU, language: 'hu' as const, vector: [0.9, 0.1] },
  { id: 'en-1', start: 0, end: en.text.length, doc: en, hash: DOC_EN, language: 'en' as const, vector: [0.8, 0.2] }
].map(c => ({
  chunkId: c.id,
  documentId: c.hash,
  documentVersionId: c.hash,
  title: c.language === 'hu' ? 'Hallgatói követelményrendszer' : 'Student requirements',
  url: null,
  language: c.language,
  headingPath: ['48. §'],
  sectionNumber: '48. §',
  page: null,
  validFrom: '2026-09-01',
  validTo: null,
  text: c.doc.text.slice(c.start, c.end),
  tokenCount: 40,
  bodyStart: c.start,
  bodyEnd: c.end,
  contentHash: c.hash,
  filters: filterRecord(c.language, c.hash),
  vector: c.vector
}));

const dense: DenseSearcher = {
  async search(vector, { n, filters }) {
    return chunks
      .filter(c => matchesFilters(c.filters, filters))
      .map(c => ({ chunkId: c.chunkId, similarity: c.vector[0]! * vector[0]! + c.vector[1]! * vector[1]! }))
      .sort((x, y) => y.similarity - x.similarity)
      .slice(0, n);
  }
};

const questions = [
  resolveQuestion(question(), texts),
  resolveQuestion(question({ id: 'SQ3-en', language: 'en', question: 'How many times can I attempt the exam of one subject in one exam period?' }), texts),
  resolveQuestion(question({ id: 'RC9', set: 'refusal', pairId: null, kind: 'requirements', groups: [], question: 'Mennyi a vizsgadíj?' }), texts)
];

function system(budget: number, snapshotDate = '2026-10-12'): SystemUnderTest {
  let clock = 0;
  return retrievalSystem({
    configuration: MVP_RETRIEVAL,
    dependencies: { bm25: buildBm25Index(chunks.map(c => ({ chunkId: c.chunkId, language: c.language, text: c.text, filters: c.filters })), { chunkConfiguration: 'test', generation: 1 }), embedQuery: async () => [1, 0], dense },
    loadChunks: async ids => ids.map(id => chunks.find(c => c.chunkId === id)!),
    contextBudget: budget,
    snapshotDate,
    now: () => (clock += 5)
  });
}

const manifest = (overrides: Partial<Parameters<typeof buildManifest>[0]> = {}): RunManifest =>
  buildManifest({
    name: 'stage1-structure-512-64-e5-hybrid',
    stage: '1',
    configuration: {
      chunk: { name: 'structure-512-64', strategy: 'structure', size: 512, overlap: 64 },
      embedding: { name: 'e5_large', model: 'intfloat/multilingual-e5-large', endpoint: 'https://openrouter.ai/api/v1', provider: 'DeepInfra', servedBy: ['DeepInfra'] },
      reranker: null,
      retrieval: { method: 'hybrid', candidates: 30, rrfK: 10, contextBudget: 3000, reranking: false }
    },
    questionSet: { checksum: 'f'.repeat(64), questions: 3 },
    snapshot: { date: '2026-10-15', checksum: snapshotChecksum([{ name: 'hkr-hu.pdf', sha256: DOC_HU }, { name: 'hkr-en.pdf', sha256: DOC_EN }]) },
    code: { commit: 'a9eac23'.padEnd(40, '0'), dirty: false },
    machine: { cpu: 'Intel(R) Core(TM) i7-14650HX', cpus: 24, memoryGb: 64, platform: 'win32 10.0.26200', arch: 'x64', node: '24.21.0' },
    seed: 20261103,
    startedAt: new Date('2026-11-09T09:00:00Z'),
    ...overrides
  });

describe('evaluation harness', () => {
  it('runs the production retrieval and context assembly and scores the answerable questions', async () => {
    const results = await runEvaluation(questions, system(3000), { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    expect(results.map(r => [r.questionId, r.set])).toEqual([['SQ3-hu', 'answerable'], ['SQ3-en', 'answerable'], ['RC9', 'refusal']]);
    const [huResult, enResult, refusal] = results;
    // The Hungarian sentence is split over two chunks with a blank between them: the union covers it
    expect(huResult!.metrics!['recall@budget']).toBe(1);
    expect(huResult!.metrics!['recall@10']).toBe(1);
    // The English version is an alternative group, so the English question is answered too
    expect(enResult!.metrics!['recall@10']).toBe(1);
    expect(refusal!.metrics).toBeNull();
    expect(refusal!.bestSimilarity).toBeCloseTo(1, 12);
    expect(huResult!.latencyMs).toBeGreaterThan(0);
  });

  it('reads Recall@budget from the assembler, which a small budget cuts', async () => {
    const [huResult] = await runEvaluation(questions.slice(0, 1), system(40), { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    expect(huResult!.contextChunkIds).toHaveLength(1);
    expect(huResult!.metrics!['recall@budget']).toBeLessThan(1);
    expect(huResult!.metrics!['recall@10']).toBe(1);
  });

  it('passes the snapshot date to the validity filter', async () => {
    const [before] = await runEvaluation(questions.slice(0, 1), system(3000, '2026-08-01'), { evidenceGate: false });
    expect(before!.rankedChunkIds).toEqual([]);
  });

  it("assembles the context with the chat's language rule unless told otherwise", async () => {
    // The three chunks as two language versions of one document; the English question ranks the
    // Hungarian chunks first by the dense branch
    const grouped = chunks.map(c => ({ ...c, translationGroup: 'hkr' }));
    const dense: DenseSearcher = { search: async () => grouped.map((c, i) => ({ chunkId: c.chunkId, similarity: 1 - i / 10 })) };
    const sut = (languagePreference?: 'ranked_list' | 'context') =>
      retrievalSystem({
        configuration: { ...MVP_RETRIEVAL, method: 'dense' },
        dependencies: { embedQuery: async () => [1, 0], dense },
        loadChunks: async ids => ids.map(id => grouped.find(c => c.chunkId === id)!),
        contextBudget: 3000,
        snapshotDate: '2026-10-12',
        ...(languagePreference && { languagePreference })
      });
    const english = questions.slice(1, 2);
    const [chat] = await runEvaluation(english, sut(), { evidenceGate: false });
    expect(chat!.contextChunkIds).toEqual(['hu-1', 'hu-2', 'en-1']);
    const [rankedList] = await runEvaluation(english, sut('ranked_list'), { evidenceGate: false });
    expect(rankedList!.contextChunkIds).toEqual(['en-1']);
  });

  it('fails rather than score a list the chunk table shortened', async () => {
    const sut = retrievalSystem({
      configuration: MVP_RETRIEVAL,
      dependencies: { bm25: buildBm25Index(chunks.map(c => ({ chunkId: c.chunkId, language: c.language, text: c.text, filters: c.filters })), { chunkConfiguration: 'test', generation: 1 }), embedQuery: async () => [1, 0], dense },
      loadChunks: async ids => ids.filter(id => id !== 'hu-2').map(id => chunks.find(c => c.chunkId === id)!),
      contextBudget: 3000,
      snapshotDate: '2026-10-12'
    });
    await expect(runEvaluation(questions.slice(0, 1), sut, { evidenceGate: false })).rejects.toThrow(/1 of the 3 ranked chunks of question SQ3-hu are not in the chunk table \(hu-2\)/);
  });

  it('records the branch times of the trace and summarises them', async () => {
    const results = await runEvaluation(questions, system(3000), { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    expect(results[0]!.timings).toMatchObject({ rerankMs: 0, translateMs: null });
    expect(results[0]!.timings!.bm25Ms).toBeGreaterThan(0);
    expect(results[0]!.timings!.denseMs).toBeGreaterThan(0);
    const summary = summarise(results);
    expect(summary.branchLatency!.bm25.median).toBeGreaterThan(0);
    expect(summary.branchLatency!.translate).toBeNull();
    expect(Object.fromEntries(Object.entries(summary.byLanguage).map(([language, entry]) => [language, entry!.count]))).toEqual({ hu: 1, en: 1 });
    expect(summaryMarkdown(manifest(), summary)).toContain('| en questions (1) |');
    expect(summaryMarkdown(manifest(), summary)).toContain('Branch times of the question');
    expect(summaryMarkdown(manifest(), summary)).toContain('one after the other: the BM25 search is synchronous and ends before the dense branch starts');
  });

  describe('a reranked run', () => {
    // A reranker that fails on its first `failures` calls and then reverses the order
    function reranked(failures: number, attempts = 3) {
      let calls = 0;
      const retries: RerankRetry[] = [];
      const pauses: number[] = [];
      let clock = 0;
      const sut = retrievalSystem({
        configuration: { ...MVP_RETRIEVAL, method: 'dense', reranking: { depth: 10, maxDocumentTokens: 512 } },
        dependencies: {
          embedQuery: async () => [1, 0],
          dense,
          reranker: {
            async rerank(_query, documents) {
              if (++calls <= failures) throw new Error('rerank endpoint returned 429');
              return { scores: documents.map((_, i) => i), servedBy: 'Fireworks' };
            }
          },
          chunkTexts: async ids => new Map(ids.map(id => [id, chunks.find(c => c.chunkId === id)!.text]))
        },
        loadChunks: async ids => ids.map(id => chunks.find(c => c.chunkId === id)!),
        contextBudget: 3000,
        snapshotDate: '2026-10-12',
        now: () => (clock += 5),
        rerankAttempts: attempts,
        rerankBackoffMs: 100,
        sleep: async ms => void pauses.push(ms),
        onRerankRetry: retry => void retries.push(retry)
      });
      return { sut, retries, pauses, calls: () => calls };
    }

    it('retries a failed reranker call after a growing pause and records the retries', async () => {
      const { sut, retries, pauses } = reranked(2);
      const [result] = await runEvaluation(questions.slice(0, 1), sut, { evidenceGate: false });
      expect(result!.bestRerankScore).toBe(2);
      expect(pauses).toEqual([100, 200]);
      expect(retries).toEqual([
        { questionId: 'SQ3-hu', attempt: 1, reason: 'rerank endpoint returned 429' },
        { questionId: 'SQ3-hu', attempt: 2, reason: 'rerank endpoint returned 429' }
      ]);
    });

    it('fails the run rather than score the fused order when every attempt fell back', async () => {
      const { sut, retries, calls } = reranked(Number.POSITIVE_INFINITY);
      await expect(runEvaluation(questions.slice(0, 1), sut, { evidenceGate: false })).rejects.toThrow(/reranking failed on question SQ3-hu in 3 attempts \(last: rerank endpoint returned 429\)/);
      expect(calls()).toBe(3);
      expect(retries).toHaveLength(2);
    });
  });

  it('asserts that the evidence gate is off', async () => {
    await expect(runEvaluation(questions, system(3000), { evidenceGate: true })).rejects.toThrow(/evidence gate must be off/);
  });

  it('summarises means, the breakdown by kind and the latency', async () => {
    const results = await runEvaluation(questions, system(3000), { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    const summary = summarise(results);
    expect(summary).toMatchObject({ answerable: 2, refusal: 1 });
    expect(summary.means['recall@10']).toBe(1);
    expect(Object.keys(summary.byKind)).toEqual(['requirements']);
    expect(summary.latency.median).toBeGreaterThan(0);
  });
});

describe('language of the hit and strata', () => {
  const languages = new Map([
    [DOC_HU, 'hu' as const],
    [DOC_EN, 'en' as const]
  ]);
  // A one-language pair whose answer is in Hungarian only
  const huOnly = [
    resolveQuestion(question({ id: 'P1-hu', pairId: 'P1', groups: [question().groups[0]!] }), texts),
    resolveQuestion(question({ id: 'P1-en', pairId: 'P1', language: 'en', question: 'How many times can I attempt an exam?', groups: [question().groups[0]!] }), texts)
  ];

  it('records the stratum, the other-language-only questions and the language of the hits', async () => {
    const results = await runEvaluation([...questions, ...huOnly], system(3000), { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts), documentLanguage: languages });
    const byId = new Map(results.map(r => [r.questionId, r]));
    // Both language versions answer SQ3, and the retrieved chunks hold both
    expect(byId.get('SQ3-hu')!.languages).toEqual({ stratum: 'both-language', otherLanguageOnly: false, hitLanguage: { budget: 'both', at5: 'both' } });
    expect(byId.get('P1-hu')!.languages).toEqual({ stratum: 'one-language', otherLanguageOnly: false, hitLanguage: { budget: 'same', at5: 'same' } });
    expect(byId.get('P1-en')!.languages).toEqual({ stratum: 'one-language', otherLanguageOnly: true, hitLanguage: { budget: 'other', at5: 'other' } });
    expect(byId.get('RC9')!.languages).toBeNull();
    const summary = summarise(results);
    expect(Object.fromEntries(Object.entries(summary.byStratum).map(([k, v]) => [k, v!.count]))).toEqual({ 'both-language': 2, 'one-language': 2, 'other-language-only': 1 });
    expect(summary.hitLanguage).toEqual({ budget: { same: 1, other: 1, both: 2, none: 0 }, at5: { same: 1, other: 1, both: 2, none: 0 } });
    expect(summaryMarkdown(manifest(), summary)).toContain('| other-language-only (1) |');
  });

  it('records no hit when no complete group is retrieved, and nothing without document languages', async () => {
    const [none] = await runEvaluation(huOnly.slice(0, 1), system(3000, '2026-08-01'), { evidenceGate: false, documentLanguage: languages });
    expect(none!.languages!.hitLanguage).toEqual({ budget: null, at5: null });
    const [plain] = await runEvaluation(huOnly.slice(0, 1), system(3000), { evidenceGate: false });
    expect(plain!.languages).toBeNull();
    expect(summarise([plain!]).hitLanguage).toBeNull();
  });

  it('refuses a marked unit whose document language is unknown', async () => {
    await expect(runEvaluation(questions.slice(0, 1), system(3000), { evidenceGate: false, documentLanguage: new Map([[DOC_HU, 'hu' as const]]) })).rejects.toThrow(/no language is known for document version b{12}/);
  });
});

describe('cross-lingual query', () => {
  function translatingSystem(translate: (query: string, call: number) => Promise<string | null>, from: ReadonlyArray<'hu' | 'en'> = ['en']) {
    let clock = 0;
    const calls: string[] = [];
    const retries: TranslationRetry[] = [];
    const pauses: number[] = [];
    const sut = retrievalSystem({
      configuration: MVP_RETRIEVAL,
      dependencies: { bm25: buildBm25Index(chunks.map(c => ({ chunkId: c.chunkId, language: c.language, text: c.text, filters: c.filters })), { chunkConfiguration: 'test', generation: 1 }), embedQuery: async () => [1, 0], dense },
      loadChunks: async ids => ids.map(id => chunks.find(c => c.chunkId === id)!),
      contextBudget: 3000,
      snapshotDate: '2026-10-12',
      now: () => (clock += 5),
      rerankBackoffMs: 100,
      translationAttempts: 3,
      sleep: async ms => void pauses.push(ms),
      onTranslationRetry: retry => void retries.push(retry),
      crossLingual: {
        from,
        translate: async (query, source, target) => {
          calls.push(`${source}>${target}: ${query}`);
          return { text: await translate(query, calls.length), servedBy: 'near-ai/fp8' };
        }
      }
    });
    return { sut, calls, retries, pauses };
  }

  it('translates the questions of the listed languages, fuses both lists and records the translation with its endpoint', async () => {
    const { sut, calls } = translatingSystem(async () => 'Hányszor vizsgázhatok?');
    const results = await runEvaluation(questions.slice(0, 2), sut, { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    expect(calls).toEqual(['en>hu: How many times can I attempt the exam of one subject in one exam period?']);
    const [huResult, enResult] = results;
    expect(huResult!.crossLingual).toBeUndefined();
    expect(enResult!.crossLingual).toEqual({ query: 'Hányszor vizsgázhatok?', language: 'hu', translateMs: 5, error: null, servedBy: 'near-ai/fp8' });
    expect(enResult!.timings!.translateMs).toBe(5);
    expect(enResult!.metrics!['recall@10']).toBe(1);
    expect(enResult!.rankedChunkIds.sort()).toEqual(['en-1', 'hu-1', 'hu-2']);
    expect(resultsCsv(results).split('\n')[2]).toContain(',Hányszor vizsgázhatok?,5,,near-ai/fp8,');
    expect(summarise(results).identicalTranslations).toEqual({ identical: 0, translated: 1 });
  });

  it('counts the translations that equalled the question in the run summary', async () => {
    const { sut } = translatingSystem(async query => query.toUpperCase());
    const results = await runEvaluation(questions.slice(0, 2), sut, { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    expect(results[1]!.crossLingual).toMatchObject({ query: null, error: null });
    expect(summarise(results).identicalTranslations).toEqual({ identical: 1, translated: 1 });
    expect(summarise(results.slice(0, 1)).identicalTranslations).toBeNull();
  });

  it('retries a failed or empty translation after a growing pause and records the retries', async () => {
    const { sut, retries, pauses } = translatingSystem(async (_query, call) => {
      if (call === 1) throw new Error('generator unavailable');
      return call === 2 ? null : 'Hányszor vizsgázhatok?';
    });
    const [, enResult] = await runEvaluation(questions.slice(0, 2), sut, { evidenceGate: false });
    expect(retries).toEqual([
      { questionId: 'SQ3-en', attempt: 1, reason: 'generator unavailable' },
      { questionId: 'SQ3-en', attempt: 2, reason: 'the translation was empty' }
    ]);
    expect(pauses).toEqual([100, 200]);
    expect(enResult!.crossLingual).toMatchObject({ query: 'Hányszor vizsgázhatok?', error: null });
  });

  it('fails the run rather than score the own retrieval of the question when every translation failed', async () => {
    const { sut, calls } = translatingSystem(async () => {
      throw new Error('generator unavailable');
    });
    await expect(runEvaluation(questions.slice(0, 2), sut, { evidenceGate: false })).rejects.toThrow(/the translation failed on question SQ3-en in 3 attempts \(last: generator unavailable\)/);
    expect(calls).toHaveLength(3);
  });
});

describe('run manifest', () => {
  it('hashes configurations canonically and names the index build', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe('{"a":[{"d":2}],"b":1}');
    expect(configurationHash({ x: 1, y: 2 })).toBe(configurationHash({ y: 2, x: 1 }));
    const m = manifest();
    expect(m.evidenceGate).toBe(false);
    expect(m.configurationHashes.reranker).toBeNull();
    expect(m.configurationHashes.build).toMatch(/^[0-9a-f]{64}$/);
  });

  it('matches two runs only when everything but the time and the serving providers matches', () => {
    const base = manifest();
    const servedElsewhere = manifest({ name: 'again', startedAt: new Date(), configuration: { ...base.configuration, embedding: { ...base.configuration.embedding, servedBy: ['Other'] } } });
    expect(manifestsMatch(base, servedElsewhere)).toBe(true);
    expect(servedElsewhere.configurationHashes).toEqual(base.configurationHashes);
    expect(manifestsMatch(base, manifest({ seed: 1 }))).toBe(false);
    expect(manifestsMatch(base, manifest({ configuration: { ...base.configuration, retrieval: { ...base.configuration.retrieval, rrfK: 60 } } }))).toBe(false);
  });

  it('records the commit and whether the tree had uncommitted changes', () => {
    const calls: string[][] = [];
    const state = codeState('.', args => (calls.push(args), args[0] === 'rev-parse' ? 'abc123\n' : ' M src/x.ts\n'));
    expect(state).toEqual({ commit: 'abc123', dirty: true });
    expect(calls).toEqual([['rev-parse', 'HEAD'], ['status', '--porcelain']]);
    expect(snapshotChecksum([{ name: 'b', sha256: '2' }, { name: 'a', sha256: '1' }])).toBe(snapshotChecksum([{ name: 'a', sha256: '1' }, { name: 'b', sha256: '2' }]));
  });
});

describe('report writer', () => {
  it('escapes CSV fields and writes per-question results', async () => {
    expect([csvField('a,b'), csvField('say "x"'), csvField(null), csvField(Number.NaN), csvField(0.5)]).toEqual(['"a,b"', '"say ""x"""', '', '', '0.5']);
    // An infinite value is written as the JSON files write it
    expect([csvField(Number.POSITIVE_INFINITY), csvField(Number.NEGATIVE_INFINITY)]).toEqual(['Infinity', '-Infinity']);
    // A one-language stratum keeps one question of each pair
    expect(comparisonSample(48, 24)).toBe('48 answerable questions in 24 pairs');
    expect(comparisonSample(24, 24)).toBe('24 answerable questions in 24 clusters of one question');
    const results = await runEvaluation(questions, system(3000), { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    const csv = resultsCsv(results).trim().split('\n');
    expect(csv[0]).toBe(
      'question,set,pair,language,kind,split,stratum,other_language_only,hit_language_budget,hit_language_at5,recall@1,recall@3,recall@5,recall@10,mrr@10,ndcg@10,recall@budget,latency_ms,bm25_ms,dense_ms,rerank_ms,retrieval_ms,best_similarity,best_rerank_score,unlocated_units,translated_query,translate_ms,translate_error,translate_served_by,ranked_chunks,context_chunks'
    );
    expect(csv).toHaveLength(4);
    expect(csv[3]!.startsWith('RC9,refusal,,hu,requirements,,,,,,,,,,,,,')).toBe(true);
  });

  it('writes the Markdown summary and the comparison table, and never overwrites a run', async () => {
    const results = await runEvaluation(questions, system(3000), { evidenceGate: false, gapIsBlank: gapIsBlankIn(texts) });
    const summary = summarise(results);
    const markdown = summaryMarkdown(manifest(), summary);
    expect(markdown).toContain('| All (2) | ');
    expect(markdown).toContain('| requirements (2) | ');
    expect(markdown).toContain('Intel(R) Core(TM) i7-14650HX, 24 logical CPUs, 64 GB');

    const values = (offset: number) => results.filter(r => r.metrics).map(r => ({ questionId: r.questionId, cluster: r.pairId!, value: r.metrics!['recall@budget'] - offset }));
    const comparisons = compareWithLeader([{ id: 'hybrid', values: values(0) }, { id: 'bm25', values: values(0.5) }], { seed: 1, resamples: 200 });
    const table = comparisonMarkdown('Recall@budget', comparisons).split('\n');
    expect(table[2]).toBe('| hybrid (leader) | 1.000 | | | | | |');
    expect(table[3]).toBe('| bm25 | 0.500 | -0.500 [-0.500, -0.500] | 0 | 0 / 1 / 0 | 1.000 | no |');
    // An infinite bound is written as such, in the table and in the JSON, never as null
    const infinite: Comparison = { ...comparisons[1]!, interval: { ...comparisons[1]!.interval!, lower: Number.NEGATIVE_INFINITY, upper: Number.POSITIVE_INFINITY, degenerate: 12 } };
    expect(comparisonMarkdown('Recall@budget', [comparisons[0]!, infinite]).split('\n')[3]).toBe('| bm25 | 0.500 | -0.500 [-inf, +inf] | 12 | 0 / 1 / 0 | 1.000 | no |');
    expect(JSON.parse(comparisonJson({ comparisons: [infinite], nan: Number.NaN })).comparisons[0].interval).toMatchObject({ lower: '-Infinity', upper: 'Infinity', degenerate: 12 });
    expect(JSON.parse(comparisonJson({ nan: Number.NaN })).nan).toBe('NaN');
    expect(comparisonCsv(comparisons).split('\n')[0]).toBe('configuration,mean,leader,difference,lower,upper,interval_method,standard_error,degenerate_resamples,better,worse,tied,sign_p,distinguished');

    const directory = join(mkdtempSync(join(tmpdir(), 'run-')), 'stage1');
    const files = writeRunFiles(directory, manifest(), results, summary);
    expect(files.map(f => f.slice(directory.length + 1))).toEqual(['manifest.json', 'results.json', 'results.csv', 'summary.json', 'summary.md']);
    expect(JSON.parse(readFileSync(files[0]!, 'utf8')).seed).toBe(20261103);
    expect(() => writeRunFiles(directory, manifest(), results, summary)).toThrow();
  });
});
