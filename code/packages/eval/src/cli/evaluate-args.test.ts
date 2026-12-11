import { describe, expect, it } from 'vitest';
import { DEFAULT_CODE_TAG, DEFAULT_SEED } from '../runs.ts';
import { parseEvaluateArgs } from './evaluate-args.ts';

describe('evaluate arguments', () => {
  it('parses a run with its defaults', () => {
    const options = parseEvaluateArgs(['run', '--questions', 'q.jsonl', '--split', 'evaluation', '--chunk', 'fixed-256-64', '--embedding', 'e5_large', '--method', 'bm25']);
    expect(options).toEqual({
      command: 'run',
      questions: 'q.jsonl',
      chunk: 'fixed-256-64',
      embedding: 'e5_large',
      method: 'bm25',
      rerank: false,
      k: 10,
      split: 'evaluation',
      stage: 'unstaged',
      seed: DEFAULT_SEED,
      codeTag: DEFAULT_CODE_TAG,
      crossLingual: 'off'
    });
    const full = parseEvaluateArgs(['run', '--questions', 'q', '--chunk', 'c', '--embedding', 'e', '--method', 'hybrid', '--rerank', '--reranker', 'r', '--k', '60', '--split', 'development', '--stage', 'dry-run', '--name', 'n', '--out', 'o', '--seed', '7', '--code-tag', 't', '--expect-checksum', 'AB'.repeat(32)]);
    expect(full).toMatchObject({ method: 'hybrid', rerank: true, reranker: 'r', k: 60, split: 'development', stage: 'dry-run', name: 'n', out: 'o', seed: 7, codeTag: 't', expectChecksum: 'ab'.repeat(32) });
    const base = ['run', '--questions', 'q', '--chunk', 'c', '--embedding', 'e', '--method', 'hybrid', '--split', 'evaluation'];
    expect(parseEvaluateArgs([...base, '--cross-lingual', 'en'])).toMatchObject({ crossLingual: 'en' });
    expect(parseEvaluateArgs([...base, '--cross-lingual', 'both'])).toMatchObject({ crossLingual: 'both' });
    expect(() => parseEvaluateArgs([...base, '--cross-lingual', 'hu'])).toThrow(/--cross-lingual takes one of off, en, both/);
  });

  it('requires the split of a run, so no run reads every question by default', () => {
    expect(() => parseEvaluateArgs(['run', '--questions', 'q', '--chunk', 'c', '--embedding', 'e', '--method', 'dense'])).toThrow(/--split is required/);
    expect(parseEvaluateArgs(['run', '--questions', 'q', '--chunk', 'c', '--embedding', 'e', '--method', 'dense', '--split', 'all'])).toMatchObject({ split: 'all' });
    expect(() => parseEvaluateArgs(['run', '--questions', 'q', '--split', 'evaluation', '--chunk', 'c', '--embedding', 'e', '--method', 'dense', '--expect-checksum', 'abc'])).toThrow(/SHA-256/);
  });

  it('refuses unknown options, missing values and bad choices', () => {
    const base = ['run', '--questions', 'q', '--split', 'evaluation', '--chunk', 'c', '--embedding', 'e', '--method', 'dense'];
    expect(() => parseEvaluateArgs([...base, '--fast'])).toThrow(/unknown option --fast/);
    expect(() => parseEvaluateArgs([...base, '--k'])).toThrow(/--k takes a value/);
    expect(() => parseEvaluateArgs([...base, '--k', '0'])).toThrow(/positive integer/);
    expect(() => parseEvaluateArgs(['run', '--questions', 'q', '--split', 'test', '--chunk', 'c', '--embedding', 'e', '--method', 'dense'])).toThrow(/--split takes one of/);
    expect(() => parseEvaluateArgs([...base, '--split', 'all'])).toThrow(/--split is given twice/);
    expect(() => parseEvaluateArgs([...base, '--chunk', 'd'])).toThrow(/given twice/);
    expect(() => parseEvaluateArgs(['run', '--questions', 'q', '--chunk', 'c', '--embedding', 'e', '--method', 'both'])).toThrow(/--method takes one of/);
    expect(() => parseEvaluateArgs(['run', '--questions', 'q', '--chunk', 'c', '--embedding', 'e'])).toThrow(/--method is required/);
    expect(() => parseEvaluateArgs(['run', 'extra'])).toThrow(/unexpected argument extra/);
    expect(() => parseEvaluateArgs([])).toThrow(/no subcommand/);
    expect(() => parseEvaluateArgs(['tune'])).toThrow(/unknown subcommand tune/);
  });

  it('parses a sweep with the k list and the development split by default', () => {
    expect(parseEvaluateArgs(['sweep', '--questions', 'q.jsonl'])).toEqual({
      command: 'sweep',
      questions: 'q.jsonl',
      split: 'development',
      embedding: 'e5_large',
      ks: [5, 10, 20, 60],
      seed: DEFAULT_SEED,
      codeTag: DEFAULT_CODE_TAG
    });
    expect(parseEvaluateArgs(['sweep', '--questions', 'q', '--k', '5,20', '--chunks', 'a, b', '--split', 'development', '--expect-checksum', 'f'.repeat(64)])).toMatchObject({ ks: [5, 20], chunks: ['a', 'b'], split: 'development', expectChecksum: 'f'.repeat(64) });
    expect(() => parseEvaluateArgs(['sweep', '--questions', 'q', '--split', 'all'])).toThrow(/development split only/);
    expect(() => parseEvaluateArgs(['sweep', '--questions', 'q', '--split', 'evaluation'])).toThrow(/development split only/);
    expect(() => parseEvaluateArgs(['sweep', '--questions', 'q', '--k', '5,5'])).toThrow(/distinct positive integers/);
    expect(() => parseEvaluateArgs(['sweep', '--questions', 'q', '--k', 'ten'])).toThrow(/distinct positive integers/);
  });

  it('parses a merge of the two runs of one configuration', () => {
    expect(parseEvaluateArgs(['merge', '--development', 'd', '--evaluation', 'e', '--out', 'o'])).toEqual({ command: 'merge', development: 'd', evaluation: 'e', stage: 'all-questions', out: 'o' });
    expect(() => parseEvaluateArgs(['merge', '--development', 'd', '--out', 'o'])).toThrow(/--evaluation/);
  });

  it('parses a comparison and checks the metric, the run list and the simplicity order', () => {
    expect(parseEvaluateArgs(['compare', '--metric', 'recall@budget', '--runs', 'a,b', '--simplicity', 'b,a', '--seed', '3', '--out', 'c'])).toEqual({
      command: 'compare',
      metric: 'recall@budget',
      runs: ['a', 'b'],
      seed: 3,
      simplicity: ['b', 'a'],
      allowDevelopment: false,
      allowDirty: false,
      translationContrast: false,
      out: 'c'
    });
    expect(
      parseEvaluateArgs(['compare', '--metric', 'mrr@10', '--runs', 'a,b', '--simplicity', 'a+b', '--latency', 'l.json', '--allow-development', '--allow-dirty', '--expect-checksum', 'f'.repeat(64)])
    ).toMatchObject({ simplicity: ['a+b'], latency: 'l.json', allowDevelopment: true, allowDirty: true, expectChecksum: 'f'.repeat(64) });
    expect(parseEvaluateArgs(['compare', '--metric', 'mrr@10', '--runs', 'a,b', '--simplicity', 'a,b', '--translation-contrast'])).toMatchObject({ translationContrast: true });
    expect(() => parseEvaluateArgs(['compare', '--metric', 'mrr@10', '--runs', 'a,b'])).toThrow(/--simplicity is required/);
    expect(() => parseEvaluateArgs(['compare', '--metric', 'recall@7', '--runs', 'a,b'])).toThrow(/metric name/);
    expect(() => parseEvaluateArgs(['compare', '--metric', 'mrr@10', '--runs', 'a'])).toThrow(/at least two/);
    expect(() => parseEvaluateArgs(['compare', '--metric', 'mrr@10'])).toThrow(/--runs is required/);
    expect(() => parseEvaluateArgs(['compare', '--metric', 'mrr', '--runs', 'a,b', '--simplicity', 'a,b'])).toThrow(/metric name, not "mrr"/);
  });

  it('restricts a comparison to one stratum', () => {
    const base = ['compare', '--metric', 'recall@budget', '--runs', 'a,b', '--simplicity', 'a,b'];
    for (const stratum of ['both-language', 'one-language', 'other-language-only', 'hu', 'en']) expect(parseEvaluateArgs([...base, '--stratum', stratum])).toMatchObject({ stratum });
    expect(parseEvaluateArgs(base)).not.toHaveProperty('stratum');
    expect(() => parseEvaluateArgs([...base, '--stratum', 'de'])).toThrow(/--stratum takes one of both-language, one-language, other-language-only, hu, en/);
  });

  it('parses the calibration, the latency session and the refusal check', () => {
    expect(parseEvaluateArgs(['calibrate', '--run', 'docs/runs/dev/x'])).toEqual({ command: 'calibrate', run: 'docs/runs/dev/x', write: false });
    expect(parseEvaluateArgs(['calibrate', '--run', 'r', '--write', '--out', 'o'])).toEqual({ command: 'calibrate', run: 'r', write: true, out: 'o' });
    expect(() => parseEvaluateArgs(['calibrate'])).toThrow(/--run is required/);
    expect(parseEvaluateArgs(['latency', '--runs', 'a,b'])).toEqual({ command: 'latency', runs: ['a', 'b'], repeats: 5 });
    expect(parseEvaluateArgs(['latency', '--runs', 'a', '--repeats', '3', '--out', 'o'])).toEqual({ command: 'latency', runs: ['a'], repeats: 3, out: 'o' });
    expect(() => parseEvaluateArgs(['latency', '--runs', 'a', '--repeats', '0'])).toThrow(/positive integer/);
    expect(() => parseEvaluateArgs(['latency'])).toThrow(/--runs is required/);
    expect(parseEvaluateArgs(['refusal-check', '--run', 'r'])).toEqual({ command: 'refusal-check', run: 'r' });
    expect(parseEvaluateArgs(['refusal-check', '--run', 'r', '--threshold', '0.8125'])).toEqual({ command: 'refusal-check', run: 'r', threshold: 0.8125 });
    expect(parseEvaluateArgs(['refusal-check', '--run', 'r', '--threshold', '-1.5'])).toMatchObject({ threshold: -1.5 });
    expect(() => parseEvaluateArgs(['refusal-check', '--run', 'r', '--threshold', 'high'])).toThrow(/--threshold takes a number/);
  });

  it('parses the builds, the description and the tool choice', () => {
    expect(parseEvaluateArgs(['builds'])).toEqual({ command: 'builds', out: 'docs/runs/builds.json' });
    expect(parseEvaluateArgs(['builds', '--out', 'b.json'])).toEqual({ command: 'builds', out: 'b.json' });
    expect(parseEvaluateArgs(['describe', '--questions', 'q.jsonl'])).toEqual({ command: 'describe', questions: 'q.jsonl', offline: false, sourceCap: 4 });
    expect(parseEvaluateArgs(['describe', '--questions', 'q', '--chunks', 'a,b', '--source-cap', '5', '--out', 'o'])).toEqual({ command: 'describe', questions: 'q', chunks: ['a', 'b'], offline: false, sourceCap: 5, out: 'o' });
    expect(parseEvaluateArgs(['describe', '--questions', 'q', '--offline'])).toMatchObject({ offline: true });
    expect(() => parseEvaluateArgs(['describe', '--questions', 'q', '--offline', '--chunks', 'a'])).toThrow(/needs the database/);
    expect(parseEvaluateArgs(['tool-choice', '--questions', 'q', '--traces', 't'])).toEqual({ command: 'tool-choice', questions: 'q', traces: 't' });
    expect(() => parseEvaluateArgs(['tool-choice', '--questions', 'q'])).toThrow(/--traces is required/);
  });
});
