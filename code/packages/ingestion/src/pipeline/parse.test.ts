import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OcrAdapter } from '@rag/models';
import { describe, expect, it } from 'vitest';
import { createFakeDb, type FakeDb } from './__fixtures__/fake-db.ts';
import { readBlocks, writeOriginal } from './files.ts';
import { parseVersion, storedOcrAdapter } from './parse.ts';

const longText = 'The application must be submitted through the Neptun system before the end of the registration week. '.repeat(3);

function seed(fake: FakeDb, filesDir: string, content: string, mimeType = 'text/html') {
  const filePath = writeOriginal(filesDir, 'v1', mimeType, Buffer.from(content));
  fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: 'u', title: 'T', documentType: 'procedure', language: 'en', status: 'active' });
  fake.insert('documentVersion', { id: 'v1', documentId: 'doc', version: 1, contentHash: 'h', filePath, mimeType, parseStatus: 'pending' });
}

describe('parseVersion', () => {
  it('parses the original from the data volume, writes the blocks and marks the version parsed', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir, `<!doctype html><html><body><nav><a href="/">Home</a></nav><main><h1>Deadlines</h1><p>${longText}</p></main></body></html>`);

    const result = await parseVersion(fake.db, 'v1', { filesDir });
    expect(result).toMatchObject({ parseStatus: 'parsed', blocks: 2, pageCount: null, ocrPages: [], transcriptionsReused: 0, transcriptionsStored: 0 });
    expect(readBlocks(filesDir, 'v1').blocks).toEqual([
      { type: 'heading', level: 1, text: 'Deadlines', page: null },
      { type: 'paragraph', text: longText.trim(), page: null }
    ]);
    expect(fake.tables.documentVersion[0]).toMatchObject({ parseStatus: 'parsed', pageCount: null, parseWarnings: [] });
  });

  it('marks a version failed with the reason when the content is not a supported format', async () => {
    const fake = createFakeDb();
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    seed(fake, filesDir, 'plain text, not a document', 'application/octet-stream');
    const result = await parseVersion(fake.db, 'v1', { filesDir });
    expect(result.parseStatus).toBe('failed');
    expect(result.warnings[0]).toMatch(/Unsupported content/);
    expect(fake.tables.documentVersion[0]).toMatchObject({ parseStatus: 'failed', parseWarnings: [expect.stringMatching(/Unsupported content/)] });
  });

  it('serves stored transcriptions, stores new ones with the model, and refuses an untranscribed page when OCR is off', async () => {
    const fake = createFakeDb();
    const calls: number[] = [];
    const ocr: OcrAdapter = { transcribePage: async (_image, { pageNumber }) => (calls.push(pageNumber), `# Page ${pageNumber}`) };
    const stored = new Map([[2, '# Stored page 2']]);
    const { adapter, counts } = storedOcrAdapter(fake.db, 'v1', stored, { filesDir: '', ocr, ocrModel: { model: 'm', provider: 'p' } });
    expect(await adapter.transcribePage(new Uint8Array(), { pageNumber: 2 })).toBe('# Stored page 2');
    expect(await adapter.transcribePage(new Uint8Array(), { pageNumber: 3 })).toBe('# Page 3');
    expect(calls).toEqual([3]);
    expect(counts).toEqual({ reused: 1, stored: 1 });
    expect(fake.tables.ocrTranscription).toEqual([expect.objectContaining({ documentVersionId: 'v1', page: 3, model: 'm', provider: 'p', text: '# Page 3' })]);

    const off = storedOcrAdapter(fake.db, 'v1', stored, { filesDir: '' });
    expect(await off.adapter.transcribePage(new Uint8Array(), { pageNumber: 2 })).toBe('# Stored page 2');
    await expect(off.adapter.transcribePage(new Uint8Array(), { pageNumber: 4 })).rejects.toThrow(/OCR is off/);
  });
});
