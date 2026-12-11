// Checks a question file against the frozen snapshot (docs/questions/README.md).
// Usage: pnpm --filter @rag/eval check-questions [--questions docs/questions/pilot-2026-10-15.jsonl]
//        [--composition [--source-cap 4]]
//
// It parses the file with the schema of the question set (one question per line, pairs complete,
// ids unique), resolves every marked unit by string search in the normalised text of its document
// version in the block dumps, prints one line per question with the located groups, lists every
// unit it could not locate and every unit it found only outside its recorded block (a warning),
// and exits with status 1 when any unit is unlocated. With --composition it also checks the
// composition the evaluation method sets for the frozen set (composition.ts: 30 pairs at 7, 7, 8 and 8 by
// kind, 10 Hungarian and 10 English refusal questions with near-miss documents of the snapshot, 10
// personal-form questions with their expected tools, the source cap) and exits with status 1 on any
// departure. It makes no model call and needs no database.

import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkComposition, COMPOSITION } from '../composition.ts';
import { loadQuestionSet, resolveQuestion } from '../questions.ts';
import { loadSnapshotDocuments, loadSnapshotTexts } from '../snapshot-texts.ts';

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
export const PILOT_QUESTIONS = 'docs/questions/pilot-2026-10-15.jsonl';

export interface CheckArgs {
  questions: string;
  composition: boolean;
  sourceCap: number;
}

export function parseArgs(argv: readonly string[]): CheckArgs {
  let questions = PILOT_QUESTIONS;
  let composition = false;
  let sourceCap: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--composition') {
      composition = true;
      continue;
    }
    if (arg !== '--questions' && arg !== '--source-cap') throw new Error(`unknown option ${arg}`);
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`${arg} takes a value`);
    i++;
    if (arg === '--questions') questions = value;
    else {
      sourceCap = Number(value);
      if (!Number.isInteger(sourceCap) || sourceCap < 1) throw new Error('--source-cap takes a positive integer');
    }
  }
  if (sourceCap !== undefined && !composition) throw new Error('--source-cap belongs to --composition');
  return { questions, composition, sourceCap: sourceCap ?? COMPOSITION.sourceCap };
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const file = resolve(CODE_ROOT, options.questions);
  const set = loadQuestionSet(file);
  const snapshot = loadSnapshotTexts(CODE_ROOT);
  console.log(`${options.questions}: ${set.questions.length} questions, sha256 ${set.checksum}; snapshot ${snapshot.date} (${snapshot.texts.size} document versions)`);
  let unlocated = 0;
  let relocated = 0;
  for (const question of set.questions) {
    const resolved = resolveQuestion(question, snapshot.texts);
    const groups = question.groups.map((group, i) => `${group.units.length} unit${group.units.length === 1 ? '' : 's'}${resolved.spanGroups.length > i ? '' : ' (unlocated)'}`);
    const located = resolved.spanGroups.map(spans => spans.map(span => `${span.document.slice(0, 12)}:${span.start}-${span.end}`).join('+')).join(' | ');
    console.log(`${resolved.unlocated.length === 0 ? 'ok ' : 'BAD'} ${question.id.padEnd(8)} ${question.set.padEnd(10)} ${question.language} ${(question.kind ?? '').padEnd(24)} groups ${groups.join(', ') || 'none'}${located ? `  ${located}` : ''}`);
    for (const { unit, reason } of resolved.unlocated) {
      unlocated++;
      console.log(`    unlocated: ${unit.document.slice(0, 12)} block ${unit.block}: ${reason}: ${unit.text.slice(0, 80)}`);
    }
    for (const { unit, block } of resolved.relocated) {
      relocated++;
      console.log(`    warning: ${unit.document.slice(0, 12)} block ${unit.block}: found once, in block ${block}: ${unit.text.slice(0, 80)}`);
    }
  }
  console.log(`${unlocated} unlocated unit${unlocated === 1 ? '' : 's'}, ${relocated} unit${relocated === 1 ? '' : 's'} found outside the recorded block`);
  if (unlocated > 0) process.exitCode = 1;
  if (options.composition) {
    const documents = loadSnapshotDocuments(CODE_ROOT);
    const report = checkComposition(set.questions, { family: document => documents.get(document)?.family, sourceCap: options.sourceCap });
    console.log(`source cap ${options.sourceCap}: ${report.pairsPerFamily.map(f => `${f.family} ${f.pairs.length}`).join(', ')}`);
    for (const problem of report.problems) console.log(`composition: ${problem}`);
    console.log(report.problems.length === 0 ? 'composition: as the evaluation method sets it' : `composition: ${report.problems.length} departure${report.problems.length === 1 ? '' : 's'}`);
    if (report.problems.length > 0) process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
