import { describe, expect, it } from 'vitest';
import type { QuestionResult } from './harness.ts';
import { mergeRuns, type StoredRunRecord } from './merge.ts';
import { evaluationManifest, type EvaluationManifestInput } from './runs.ts';

const input = (split: 'development' | 'evaluation', overrides: Partial<EvaluationManifestInput> = {}): EvaluationManifestInput => ({
  name: 'fixed-384-0-e5_large-dense',
  stage: split === 'development' ? 'calibration' : 'stage1',
  chunk: { name: 'fixed-384-0', strategy: 'fixed', size: 384, overlap: 0, tokeniser: 't', bm25Generation: 1 },
  embedding: { name: 'e5_large', model: 'm', endpoint: 'e', provider: 'DeepInfra', servedBy: [split === 'development' ? 'DeepInfra' : 'Other'], dimensions: 1024, passagePrefix: 'passage: ', queryPrefix: 'query: ', maxInputTokens: 512 },
  reranker: null,
  retrieval: { method: 'dense', candidates: 30, rrfK: 10, contextBudget: 3000, reranking: false, languagePreference: 'context' },
  questionSet: { checksum: 'f'.repeat(64), questions: 1, file: 'q.jsonl', split },
  snapshot: { date: '2026-10-15', checksum: 'a'.repeat(64), dumps: [] },
  code: { commit: split === 'development' ? 'd'.repeat(40) : 'e'.repeat(40), dirty: split === 'development' },
  codeTag: { name: 'eval-code', commit: 'c'.repeat(40) },
  seed: 1,
  startedAt: new Date(split === 'development' ? '2026-12-11T10:00:00Z' : '2026-10-28T10:00:00Z'),
  unlocated: [],
  ...overrides
});

const result = (questionId: string): QuestionResult => ({ questionId } as QuestionResult);
const record = (split: 'development' | 'evaluation', ids: string[], overrides: Partial<EvaluationManifestInput> = {}): StoredRunRecord => ({
  directory: `runs/${split}`,
  manifest: evaluationManifest(input(split, overrides)),
  results: ids.map(result)
});

describe('merging the two splits of one configuration', () => {
  it('joins the results and records both runs', () => {
    const { manifest, results } = mergeRuns(record('development', ['A-hu']), record('evaluation', ['B-hu', 'B-en']), 'all-questions');
    expect(results.map(r => r.questionId)).toEqual(['A-hu', 'B-hu', 'B-en']);
    expect(manifest.questionSet).toMatchObject({ split: 'all', questions: 3 });
    expect(manifest.stage).toBe('all-questions');
    expect(manifest.code).toEqual({ commit: 'e'.repeat(40), dirty: true });
    expect(manifest.configuration.embedding.servedBy).toEqual(['DeepInfra', 'Other']);
    expect(manifest.startedAt).toBe('2026-10-28T10:00:00.000Z');
    expect(manifest.mergedFrom.map(m => [m.split, m.questions])).toEqual([['development', 1], ['evaluation', 2]]);
  });

  it('refuses runs of another configuration, swapped splits or shared questions', () => {
    expect(() => mergeRuns(record('development', ['A-hu']), record('evaluation', ['B-hu'], { retrieval: { method: 'hybrid', candidates: 30, rrfK: 10, contextBudget: 3000, reranking: false, languagePreference: 'context' } }), 's')).toThrow(/retrieval configuration/);
    expect(() => mergeRuns(record('evaluation', ['A-hu']), record('evaluation', ['B-hu']), 's')).toThrow(/not the development split/);
    expect(() => mergeRuns(record('development', ['A-hu']), record('evaluation', ['A-hu']), 's')).toThrow(/share questions/);
    expect(() => mergeRuns(record('development', ['A-hu'], { codeTag: { name: 'other', commit: null } }), record('evaluation', ['B-hu']), 's')).toThrow(/code tag/);
  });
});
