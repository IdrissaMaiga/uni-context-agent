// Converts the question drafts into the JSON Lines file the evaluation reads (convert-questions.ts).
// Usage: pnpm --filter @rag/eval convert-questions (--dry-run | --out <jsonl>) [--personal <jsonl>]
//        [--drafts docs/question-drafts.md] [--question-set docs/question-set.md]
//        [--pilot docs/questions/pilot-2026-10-15.jsonl] [--root <code directory with corpus/>]
//
// It reads the drafts, the pilot encoding and the pilot texts, resolves every document of the
// drafts to the SHA-256 of its version through the frozen block dumps (checked against the snapshot
// manifest), locates every marked unit in the normalised text of its version, and runs the
// composition check of the frozen set (composition.ts). Every problem is listed; the command exits
// with status 1 when there is one. --dry-run writes nothing; --out writes the converted file, never
// over an existing one, with the split unset (the split script draws it at the freeze), and only
// when there is no problem at all: a file with a problem is never written. Without
// the dumps on the machine the documents stay unresolved and the problems say so. It makes no model
// call and needs no database.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkComposition } from '../composition.ts';
import { convertQuestionSet, documentResolver, parseDocumentTable, questionSetContent } from '../convert-questions.ts';
import { resolveQuestion } from '../questions.ts';
import { loadSnapshotDocuments, loadSnapshotTexts, snapshotAvailable, SNAPSHOT_DUMPS } from '../snapshot-texts.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export interface ConvertArgs {
  dryRun: boolean;
  out?: string;
  personal?: string;
  drafts: string;
  questionSet: string;
  pilot: string;
  root: string;
}

// What --out does with the problems found: the file is written only when there is none
export function outDecision(problems: readonly string[]): { write: true } | { write: false; reason: string } {
  return problems.length === 0 ? { write: true } : { write: false, reason: `${problems.length} problem${problems.length === 1 ? '' : 's'} listed above; resolve every one before the file is written` };
}

export const CONVERT_DEFAULTS = { drafts: 'docs/question-drafts.md', questionSet: 'docs/question-set.md', pilot: 'docs/questions/pilot-2026-10-15.jsonl' } as const;

export function parseConvertArgs(argv: readonly string[]): ConvertArgs {
  const values: Record<string, string> = {};
  let dryRun = false;
  const known = ['--out', '--personal', '--drafts', '--question-set', '--pilot', '--root'];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (!known.includes(arg)) throw new Error(`unknown option ${arg}`);
    if (arg in values) throw new Error(`${arg} is given twice`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} takes a value`);
    values[arg] = value;
    i++;
  }
  if (dryRun === ('--out' in values)) throw new Error('give either --dry-run or --out <jsonl>');
  if (values['--out'] !== undefined && !values['--out'].endsWith('.jsonl')) throw new Error('--out names a .jsonl file');
  return {
    dryRun,
    ...(values['--out'] !== undefined && { out: values['--out'] }),
    ...(values['--personal'] !== undefined && { personal: values['--personal'] }),
    drafts: values['--drafts'] ?? CONVERT_DEFAULTS.drafts,
    questionSet: values['--question-set'] ?? CONVERT_DEFAULTS.questionSet,
    pilot: values['--pilot'] ?? CONVERT_DEFAULTS.pilot,
    root: values['--root'] ?? CODE_ROOT
  };
}

function main(): void {
  const args = parseConvertArgs(process.argv.slice(2));
  const read = (file: string) => readFileSync(resolve(CODE_ROOT, file), 'utf8');
  const drafts = read(args.drafts);
  const root = resolve(CODE_ROOT, args.root);
  const available = snapshotAvailable(root);
  const documents = available ? loadSnapshotDocuments(root) : null;
  // The raw text of every block of the dumps, for the table rows quoted without their empty cells
  const blocks = new Map<string, string>();
  if (available)
    for (const dump of SNAPSHOT_DUMPS)
      for (const line of readFileSync(join(root, dump), 'utf8').split(/\r?\n/u)) {
        if (!line.trim()) continue;
        const record = JSON.parse(line) as { sha256: string; block: number; text: string };
        blocks.set(`${record.sha256}:${record.block}`, record.text);
      }
  const conversion = convertQuestionSet({
    drafts,
    questionSet: read(args.questionSet),
    pilot: read(args.pilot),
    ...(args.personal && { personal: read(args.personal) }),
    resolve: documentResolver(parseDocumentTable(drafts), documents),
    blockText: (document, block) => blocks.get(`${document}:${block}`)
  });
  const problems = [...conversion.problems];
  if (available) {
    const texts = loadSnapshotTexts(root).texts;
    for (const question of conversion.questions)
      for (const { unit, reason } of resolveQuestion(question, texts).unlocated) problems.push(`${question.id}: unit of ${unit.document.slice(0, 12)} block ${unit.block} unlocated: ${reason}`);
  } else {
    problems.push(`the snapshot dumps are not under ${root}, so no document is resolved and no unit is located`);
  }
  const composition = checkComposition(conversion.questions, { family: document => documents?.get(document)?.family });
  problems.push(...composition.problems.map(problem => `composition: ${problem}`));

  const content = questionSetContent(conversion.questions);
  const checksum = createHash('sha256').update(content).digest('hex');
  const counts = (set: string) => conversion.questions.filter(q => q.set === set).length;
  for (const problem of problems) console.log(`problem: ${problem}`);
  console.log(`${counts('answerable')} answerable, ${counts('refusal')} refusal and ${counts('personal')} personal-form questions; ${problems.length} problem${problems.length === 1 ? '' : 's'}; content sha256 ${checksum}`);
  if (args.out) {
    const decision = outDecision(problems);
    if (decision.write) {
      writeFileSync(resolve(CODE_ROOT, args.out), content, { flag: 'wx' });
      console.log(`written to ${args.out}`);
    } else {
      console.log(`nothing written to ${args.out}: ${decision.reason}`);
    }
  } else {
    console.log('dry run: nothing written');
  }
  if (problems.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
