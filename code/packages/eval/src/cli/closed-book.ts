// The closed-book baseline: the 80 questions of the answer check put to the configured generator
// without retrieval, without documents and without the evidence gate, to show what the hosted model
// answers from its own knowledge. Same model, provider pinning, routing policy, greedy decoding and
// minimal reasoning as the chat (completeText of @rag/models). The answers are graded afterwards by
// reading them against the reference answers, as the answer check is.
//
// Usage: pnpm --filter @rag/eval closed-book --questions <results.jsonl of an answer check> --out <dir>
// OPENROUTER_API_KEY and GENERATOR_* come from code/.env.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { completeText, createGenerator } from '@rag/models';
import { isGeneratorConfigured, loadGeneratorConfig, readProjectEnv } from '@rag/shared';

const CODE_ROOT = resolve(fileURLToPath(new URL('../../../../', import.meta.url)));

// The same date and audience as the chat; no instruction to refuse beyond saying it does not know
export const CLOSED_BOOK_SYSTEM = [
  'You are an assistant for the students of the John von Neumann Faculty of Informatics of Óbuda University, Budapest,',
  'in the Computer Science Engineering BSc programme. Today is 11 December 2026, in the 2026/2027 academic year.',
  'Answer the question in the language in which it is asked, briefly. If you do not know the answer, say so.'
].join(' ');

interface Item { id: string; language: string; answerable: boolean; question: string; expectedAnswer: string | null }

async function main() {
  const { values } = parseArgs({ options: { questions: { type: 'string' }, out: { type: 'string' } } });
  if (!values.questions || !values.out) throw new Error('usage: closed-book --questions <results.jsonl> --out <dir>');
  const out = resolve(CODE_ROOT, values.out);
  if (existsSync(out)) throw new Error(`${values.out} exists`);
  const items: Item[] = readFileSync(resolve(CODE_ROOT, values.questions), 'utf8').split('\n').filter(Boolean).map(line => {
    const r = JSON.parse(line);
    return { id: r.id, language: r.language, answerable: r.answerable, question: r.question, expectedAnswer: r.expectedAnswer ?? null };
  });
  const env = readProjectEnv();
  if (!isGeneratorConfigured(env)) throw new Error('no generator configured');
  const config = loadGeneratorConfig(env);
  const generator = createGenerator(config);
  mkdirSync(out, { recursive: true });
  const rows = [];
  for (const item of items) {
    const result = await completeText(generator, { system: CLOSED_BOOK_SYSTEM, prompt: item.question, maxOutputTokens: 600 });
    rows.push({ ...item, answer: result.text.trim(), servedBy: result.servedBy, inputTokens: result.inputTokens, outputTokens: result.outputTokens });
    process.stdout.write('.');
  }
  writeFileSync(join(out, 'results.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(join(out, 'manifest.json'), JSON.stringify({
    what: 'closed-book baseline: the generator without retrieval',
    model: generator.description, system: CLOSED_BOOK_SYSTEM, questions: values.questions, count: rows.length,
    servedBy: [...new Set(rows.map(r => r.servedBy))]
  }, null, 2) + '\n');
  console.log(`\n${rows.length} answers in ${values.out}`);
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
