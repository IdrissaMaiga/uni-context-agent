import type { QuestionResult } from './harness.ts';
import type { EvaluationManifest } from './runs.ts';

// One configuration scored on all questions of the set (evaluation method, section 4): the run of
// its development questions and the run of its other questions, joined into one record. Retrieval
// is deterministic for a fixed build, model endpoint and code tag (a repeated run returns the same
// ranked lists), so the joined record equals a run over all questions. The two runs must share
// every setting that defines a run; the record names both of them.

export interface StoredRunRecord {
  directory: string;
  manifest: EvaluationManifest;
  results: QuestionResult[];
}

export interface MergedManifest extends EvaluationManifest {
  mergedFrom: Array<{ directory: string; split: string; questions: number; startedAt: string; code: EvaluationManifest['code'] }>;
}

const union = (a: readonly string[] = [], b: readonly string[] = []) => [...new Set([...a, ...b])].sort();

export function mergeRuns(development: StoredRunRecord, evaluation: StoredRunRecord, stage: string): { manifest: MergedManifest; results: QuestionResult[] } {
  const d = development.manifest;
  const e = evaluation.manifest;
  if (d.questionSet.split !== 'development') throw new Error(`${development.directory} ran on the ${d.questionSet.split} split, not the development split`);
  if (e.questionSet.split !== 'evaluation') throw new Error(`${evaluation.directory} ran on the ${e.questionSet.split} split, not the evaluation split`);
  const same: Array<[string, (m: EvaluationManifest) => unknown]> = [
    ['question file', m => m.questionSet.file],
    ['question-set checksum', m => m.questionSet.checksum],
    ['snapshot checksum', m => m.snapshot.checksum],
    ['build', m => m.configurationHashes.build],
    ['chunk configuration', m => m.configurationHashes.chunk],
    ['embedding configuration', m => m.configurationHashes.embedding],
    ['reranker configuration', m => m.configurationHashes.reranker],
    ['retrieval configuration', m => m.configurationHashes.retrieval],
    ['code tag', m => `${m.codeTag.name} ${m.codeTag.commit ?? '(no commit)'}`]
  ];
  for (const [name, read] of same) {
    if (read(d) !== read(e)) throw new Error(`${development.directory} and ${evaluation.directory} differ in the ${name}, so they are not one configuration`);
  }
  const ids = new Set(development.results.map(r => r.questionId));
  const overlap = evaluation.results.filter(r => ids.has(r.questionId)).map(r => r.questionId);
  if (overlap.length > 0) throw new Error(`the two runs share questions (${overlap.slice(0, 3).join(', ')}), so they are not the two splits`);
  const results = [...development.results, ...evaluation.results];
  const manifest: MergedManifest = {
    ...e,
    stage,
    startedAt: [d.startedAt, e.startedAt].sort()[0]!,
    configuration: {
      ...e.configuration,
      embedding: { ...e.configuration.embedding, servedBy: union(d.configuration.embedding.servedBy, e.configuration.embedding.servedBy) },
      reranker: e.configuration.reranker && { ...e.configuration.reranker, servedBy: union(d.configuration.reranker?.servedBy, e.configuration.reranker.servedBy) }
    },
    questionSet: { ...e.questionSet, split: 'all', questions: results.length },
    code: { ...e.code, dirty: d.code.dirty || e.code.dirty },
    unlocated: [...d.unlocated, ...e.unlocated],
    relocated: [...(d.relocated ?? []), ...(e.relocated ?? [])],
    mergedFrom: [development, evaluation].map(run => ({
      directory: run.directory,
      split: run.manifest.questionSet.split,
      questions: run.results.length,
      startedAt: run.manifest.startedAt,
      code: run.manifest.code
    }))
  };
  return { manifest, results };
}
