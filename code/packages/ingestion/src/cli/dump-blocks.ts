// Writes the block dump of a set of documents as JSON Lines.
// Usage: pnpm --filter @rag/ingestion dump [--curriculum-records] <out.jsonl> <file> [file...]
// --curriculum-records writes the subject rows of curriculum tables as records with their column
// names (parsers/curriculum.ts); without it the dump is the one of the frozen snapshot.
// OCR runs for pages without text in their body when OCR_MODEL is set in code/.env (or in the
// shell, which takes precedence): on OpenRouter by default, or on a local OpenAI-compatible server
// with OCR_BACKEND=openai-compatible and OCR_BASE_URL.

import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { isOcrConfigured, loadOcrConfig, readProjectEnv } from '@rag/shared';
import { createOcrFromConfig, type OcrAdapter } from '@rag/models';
import { dumpBlocks } from '../dump.ts';
import { parseDocument } from '../parsers/index.ts';

const MIME_BY_EXTENSION: Record<string, string> = {
  '.html': 'text/html',
  '.htm': 'text/html'
};

function ocrFromEnv(): OcrAdapter | undefined {
  const env = readProjectEnv();
  if (!isOcrConfigured(env)) return undefined;
  const config = loadOcrConfig(env);
  console.error(`OCR: ${config.model} via ${config.backend === 'openrouter' ? `OpenRouter, pinned to ${config.provider}` : config.baseURL}`);
  return createOcrFromConfig(config);
}

const args = process.argv.slice(2);
const curriculumRecords = args.includes('--curriculum-records');
const [output, ...files] = args.filter(arg => arg !== '--curriculum-records');
if (!output || files.length === 0) {
  console.error('Usage: dump-blocks [--curriculum-records] <out.jsonl> <file> [file...]');
  process.exit(2);
}

const ocr = ocrFromEnv();
if (!ocr) console.error('OCR is off: pages without a text layer are reported, not transcribed.');

const lines: string[] = [];
let failed = 0;

for (const file of files) {
  try {
    const bytes = new Uint8Array(await readFile(file));
    const mimeType = MIME_BY_EXTENSION[extname(file).toLowerCase()];
    const parsed = await parseDocument(bytes, { ...(mimeType && { mimeType }), ...(ocr && { ocr }), ...(curriculumRecords && { curriculumRecords }) });
    const records = dumpBlocks(basename(file), bytes, parsed);
    lines.push(...records.map(record => JSON.stringify(record)));
    const ocrNote = parsed.ocrPages.length ? `, OCR pages ${parsed.ocrPages.join(', ')}` : '';
    console.error(`${basename(file)}: ${records.length} blocks${parsed.pageCount ? `, ${parsed.pageCount} pages` : ''}${ocrNote}`);
    for (const warning of parsed.warnings) console.error(`  warning: ${warning}`);
  } catch (error) {
    failed++;
    console.error(`${basename(file)}: FAILED ${(error as Error).message}`);
  }
}

await writeFile(output, lines.length ? `${lines.join('\n')}\n` : '');
console.error(`Wrote ${lines.length} blocks to ${output}${failed ? ` (${failed} file(s) failed)` : ''}`);
process.exit(failed ? 1 : 0);
