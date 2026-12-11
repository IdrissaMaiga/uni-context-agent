// The split draw of the freeze (split.ts; docs/evaluation-method.md, section 1).
// Usage: pnpm --filter @rag/eval split --questions <jsonl> --seed <int> --out <jsonl>
//
// It parses the question file, reads the language and the language-version family of every
// document version the questions name (marked units and near-miss documents) from the database,
// draws the development split with the seed, and writes the question file with the split of every
// question to --out, with the draw beside it in <out>.split.json (the seed, the source file and its
// checksum, the checksum of the written file, the admissible sets the seed chose among, and the
// refusal rule that applied). An existing file is never written over. DATABASE_URL names the
// database (through the tunnel on the laptop).

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDb, translationGroupKey } from '@rag/db';
import { loadQuestionSet, type Question } from '../questions.ts';
import { applySplit, drawSplit, type DocumentInfo } from '../split.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const posix = (path: string) => relative(CODE_ROOT, path).split('\\').join('/');

export interface SplitArgs {
  questions: string;
  seed: number;
  out: string;
}

export function parseSplitArgs(argv: readonly string[]): SplitArgs {
  const values: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!['--questions', '--seed', '--out'].includes(arg)) throw new Error(`unknown option ${arg}`);
    if (arg in values) throw new Error(`${arg} is given twice`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} takes a value`);
    values[arg] = value;
    i++;
  }
  for (const name of ['--questions', '--seed', '--out']) if (!(name in values)) throw new Error(`${name} is required`);
  const seed = Number(values['--seed']);
  if (!Number.isInteger(seed) || seed < 0) throw new Error('--seed takes a non-negative integer');
  if (!values['--out']!.endsWith('.jsonl')) throw new Error('--out names a .jsonl file');
  return { questions: values['--questions']!, seed, out: values['--out']! };
}

// The question file with the split of every question, one line per question in the order of the
// source; the other fields keep their order, and split is set in place or added last
export function splitFileContent(source: string, split: readonly Question[]): string {
  const byId = new Map(split.map(q => [q.id, q.split]));
  return (
    source
      .split(/\r?\n/u)
      .filter(line => line.trim())
      .map(line => {
        const record = JSON.parse(line) as Record<string, unknown>;
        const value = byId.get(record['id'] as string);
        if (value !== undefined) record['split'] = value;
        return JSON.stringify(record);
      })
      .join('\n') + '\n'
  );
}

async function main(): Promise<void> {
  const args = parseSplitArgs(process.argv.slice(2));
  const source = resolve(CODE_ROOT, args.questions);
  const set = loadQuestionSet(source);
  const hashes = [...new Set(set.questions.flatMap(q => [...q.groups.flatMap(g => g.units.map(u => u.document)), ...(q.nearMissDocuments ?? [])]))];
  const db = createDb();
  let documents: Map<string, DocumentInfo>;
  try {
    const rows = await db.documentVersion.findMany({
      where: { contentHash: { in: hashes } },
      select: { contentHash: true, document: { select: { id: true, language: true, languageVersionId: true, languageVersionOf: { select: { id: true } } } } }
    });
    documents = new Map(
      rows.map(row => {
        const partner = row.document.languageVersionId ?? row.document.languageVersionOf?.id ?? null;
        return [row.contentHash, { language: row.document.language, family: translationGroupKey(row.document.id, partner) ?? row.document.id }];
      })
    );
  } finally {
    await db.$disconnect();
  }
  const draw = drawSplit(set.questions, documents, args.seed);
  const content = splitFileContent(readFileSync(source, 'utf8'), applySplit(set.questions, draw));
  const out = resolve(CODE_ROOT, args.out);
  writeFileSync(out, content, { flag: 'wx' });
  const record = {
    source: { file: posix(source), sha256: set.checksum },
    output: { file: posix(out), sha256: createHash('sha256').update(content).digest('hex') },
    ...draw
  };
  writeFileSync(out.replace(/\.jsonl$/u, '.split.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  console.log(
    `split with seed ${args.seed}: development pairs ${draw.development.pairs.join(', ')} (of ${draw.candidates.answerable} admissible sets), refusal ${draw.development.refusal.join(', ')}; ` +
      `evaluation ${draw.evaluation.pairs.length} pairs (${draw.strata.evaluation['both-language']} two-language, ${draw.strata.evaluation['one-language']} one-language; ${Object.entries(draw.kinds.evaluation).map(([kind, n]) => `${kind} ${n}`).join(', ')}) and ${draw.evaluation.refusal.length} refusal questions; ` +
      `refusal rule ${draw.refusalRule.applied}${draw.refusalRule.overlapping.length > 0 ? ` (evaluation questions sharing a near-miss document with the development split: ${draw.refusalRule.overlapping.join(', ')})` : ''}; ` +
      `written to ${posix(out)} (sha256 ${record.output.sha256})`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
}
