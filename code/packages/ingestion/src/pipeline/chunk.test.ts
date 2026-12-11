import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chunkEmbeddingText, XLM_R_TOKENISER, type Block } from '@rag/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTokeniser, type Tokeniser } from '../chunking/index.ts';
import { createFakeDb, type FakeDb } from './__fixtures__/fake-db.ts';
import { chunkVersion, documentTagSlugs, sha256 } from './chunk.ts';
import { writeBlocks } from './files.ts';
import type { ChunkConfigurationRow } from './types.ts';

const STRUCTURE: ChunkConfigurationRow = { id: 'cfg-structure', name: 'structure-512-64', strategy: 'structure', size: 512, overlap: 64, tokeniser: XLM_R_TOKENISER };
const SEMANTIC: ChunkConfigurationRow = { id: 'cfg-semantic', name: 'semantic-512', strategy: 'semantic', size: 512, overlap: 0, tokeniser: XLM_R_TOKENISER };

const blocks: Block[] = [
  { type: 'heading', level: 1, text: 'Tanulmányi ügyek', page: null },
  { type: 'heading', level: 2, text: '1. § Beiratkozás', page: null },
  { type: 'paragraph', text: 'A hallgató a félév első hetében iratkozik be a Neptun rendszerben. A késedelmes beiratkozás díjköteles.', page: null },
  { type: 'heading', level: 2, text: '2. § Vizsgák', page: null },
  { type: 'paragraph', text: 'A vizsgára a vizsga napja előtt legalább 24 órával kell jelentkezni. A jelentkezés a Neptunban történik.', page: null }
];

// A served document with a current version, two tags (one through the source) and its blocks on the volume
function seed(fake: FakeDb, filesDir: string) {
  fake.insert('source', { id: 'src', name: 'faculty', kind: 'page', location: 'https://nik.uni-obuda.hu/tanulmanyi-ugyek/' });
  fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: 'https://nik.uni-obuda.hu/tanulmanyi-ugyek/', title: 'Tanulmányi ügyek', documentType: 'procedure', programmes: ['MI-BSc'], language: 'hu', validFrom: new Date('2026-09-01T00:00:00Z'), validTo: null, status: 'active', currentVersionId: 'v1' });
  fake.insert('documentVersion', { id: 'v1', documentId: 'doc', version: 1, contentHash: 'h1', filePath: 'documents/v1/original.html', mimeType: 'text/html', parseStatus: 'parsed' });
  fake.insert('tag', { id: 't1', slug: 'exams', labelHu: 'Vizsgák', labelEn: 'Exams' });
  fake.insert('tag', { id: 't2', slug: 'faculty', labelHu: 'Kar', labelEn: 'Faculty' });
  fake.insert('documentTag', { documentId: 'doc', tagId: 't1' });
  fake.insert('sourceTag', { sourceId: 'src', tagId: 't2' });
  writeBlocks(filesDir, 'v1', { blocks, pageCount: null, ocrPages: [], warnings: [] });
}

describe('chunkVersion', () => {
  let tokeniser: Tokeniser;
  beforeAll(async () => {
    tokeniser = await loadTokeniser();
  });

  it('reads the blocks from the volume, cuts them and writes rows with the filter fields, tags and content hash', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    expect(await documentTagSlugs(fake.db, 'doc', 'src')).toEqual(['exams', 'faculty']);

    const result = await chunkVersion(fake.db, 'v1', STRUCTURE, { filesDir, tokeniser });
    expect(result.chunks).toBeGreaterThan(0);
    expect(result.chunkIds).toHaveLength(result.chunks);
    const rows = fake.tables.chunk;
    expect(rows).toHaveLength(result.chunks);
    for (const row of rows) {
      expect(row).toMatchObject({ documentVersionId: 'v1', chunkConfigurationId: STRUCTURE.id, language: 'hu', programmes: ['MI-BSc'], documentType: 'procedure', validTo: null, tags: ['exams', 'faculty'] });
      expect(row.validFrom).toEqual(new Date('2026-09-01T00:00:00Z'));
      expect(row.contentHash).toBe(sha256(chunkEmbeddingText(row.headingPath as string[], row.text as string)));
      expect(row.tokenCount).toBeLessThanOrEqual(512);
    }
    expect(rows.map(row => row.chunkIndex)).toEqual(rows.map((_, i) => i));
    expect(result.tokens).toBe(rows.reduce((sum, row) => sum + (row.tokenCount as number), 0));
  });

  it('replaces the rows of the same configuration on a second run and keeps those of another', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    const first = await chunkVersion(fake.db, 'v1', STRUCTURE, { filesDir, tokeniser });
    const embedSentences = async (sentences: string[]) => sentences.map((_, i) => [Math.cos(i), Math.sin(i)]);
    const semantic = await chunkVersion(fake.db, 'v1', SEMANTIC, { filesDir, tokeniser, embedSentences });
    expect(fake.tables.chunk).toHaveLength(first.chunks + semantic.chunks);

    const second = await chunkVersion(fake.db, 'v1', STRUCTURE, { filesDir, tokeniser });
    expect(second.chunks).toBe(first.chunks);
    expect(fake.tables.chunk).toHaveLength(first.chunks + semantic.chunks);
    expect(fake.tables.chunk.filter(row => row.chunkConfigurationId === STRUCTURE.id).map(row => row.id)).toEqual(second.chunkIds);
    expect(second.chunkIds.some(id => first.chunkIds.includes(id))).toBe(false);
  });

  it('needs the sentence embedder for the semantic strategy', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir);
    await expect(chunkVersion(fake.db, 'v1', SEMANTIC, { filesDir, tokeniser })).rejects.toThrow(/embedSentences/);
  });
});
