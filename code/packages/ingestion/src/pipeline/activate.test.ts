import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vectorTableName } from '@rag/db';
import { buildBm25Index, writeIndexFile } from '@rag/retrieval';
import { describe, expect, it } from 'vitest';
import { createFakeDb } from './__fixtures__/fake-db.ts';
import { activateConfiguration } from './activate.ts';
import { bm25Directory } from './files.ts';
import { indexableChunk } from './indexer.ts';

// `cli activate` (architecture.md, Sections 5.7 and 10.3): the switch of the active configuration to a
// built configuration, checked under the lock of the active row and written in one transaction

const NOW = new Date('2026-11-10T12:00:00Z');

function setup(options: { vectors?: number; indexed?: string[] } = {}) {
  const fake = createFakeDb({ now: () => NOW });
  const filesDir = mkdtempSync(join(tmpdir(), 'activate-'));
  fake.insert('chunkConfiguration', { id: 'cfg-s', name: 'structure-512-64' });
  fake.insert('chunkConfiguration', { id: 'cfg-f', name: 'fixed-256-64' });
  fake.insert('embeddingConfiguration', { id: 'emb-e5', name: 'e5_large' });
  fake.insert('activeConfiguration', { id: 1, chunkConfigurationId: 'cfg-s', embeddingConfigurationId: 'emb-e5', retrievalMethod: 'hybrid', bm25Generation: 3, activatedAt: new Date('2026-10-20T00:00:00Z') });
  fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: 'u', title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1' });
  fake.insert('document', { id: 'excluded', sourceId: 'src', canonicalUrl: 'x', title: 'X', documentType: 'procedure', language: 'hu', status: 'excluded', currentVersionId: 'vx' });
  const rows = ['f1', 'f2'].map(id => ({ id, language: 'hu' as const, headingPath: [], text: `text ${id}`, programmes: [], documentType: 'procedure' as const, validFrom: null, validTo: null, tags: [], documentVersionId: 'v1' }));
  for (const row of rows) fake.insert('chunk', { ...row, chunkConfigurationId: 'cfg-f' });
  fake.insert('chunk', { id: 'fx', documentVersionId: 'vx', chunkConfigurationId: 'cfg-f' });
  const table = new Map<string, { configurationId: string; vector: string }>();
  for (const row of rows.slice(0, options.vectors ?? rows.length)) table.set(row.id, { configurationId: 'cfg-f', vector: '[0]' });
  fake.vectors.set(vectorTableName('e5_large'), table);
  fake.insert('indexGeneration', { chunkConfigurationId: 'cfg-f', generation: 1, origin: 'build', host: 'laptop' });
  fake.insert('indexGeneration', { chunkConfigurationId: 'cfg-f', generation: 2, origin: 'build', host: 'laptop' });
  mkdirSync(bm25Directory(filesDir), { recursive: true });
  const indexed = rows.filter(row => (options.indexed ?? rows.map(r => r.id)).includes(row.id));
  writeIndexFile(bm25Directory(filesDir), buildBm25Index(indexed.map(indexableChunk), { chunkConfiguration: 'fixed-256-64', generation: 2 }));
  return { fake, filesDir };
}

describe('activate', () => {
  it('switches to the newest generation of a built configuration, with the activation time, in one write', async () => {
    const { fake, filesDir } = setup();
    const result = await activateConfiguration(fake.db, { configuration: 'fixed-256-64', filesDir, now: () => NOW });
    expect(result).toMatchObject({ chunkConfiguration: 'fixed-256-64', embeddingConfiguration: 'e5_large', method: 'hybrid', generation: 2, versions: 1, chunks: 2, vectors: 2, previous: { chunkConfiguration: 'structure-512-64', method: 'hybrid', generation: 3 } });
    expect(fake.tables.activeConfiguration[0]).toMatchObject({ chunkConfigurationId: 'cfg-f', embeddingConfigurationId: 'emb-e5', bm25Generation: 2, activatedAt: NOW });
    // The check ran under the lock of the active row
    expect(fake.statements[0]).toMatch(/FOR UPDATE/u);
  });

  it('switches the retrieval method when one is given, keeps it otherwise', async () => {
    const { fake, filesDir } = setup();
    const result = await activateConfiguration(fake.db, { configuration: 'fixed-256-64', method: 'dense', filesDir, now: () => NOW });
    expect(result.method).toBe('dense');
    expect(result.previous.method).toBe('hybrid');
    expect(fake.tables.activeConfiguration[0]).toMatchObject({ retrievalMethod: 'dense' });
  });

  it('skips BM25 checks for dense retrieval, so a configuration without an index file activates', async () => {
    const fake = createFakeDb({ now: () => NOW });
    const filesDir = mkdtempSync(join(tmpdir(), 'activate-'));
    fake.insert('chunkConfiguration', { id: 'cfg-s', name: 'structure-512-64' });
    fake.insert('chunkConfiguration', { id: 'cfg-f', name: 'fixed-384-0' });
    fake.insert('embeddingConfiguration', { id: 'emb-e5', name: 'e5_large' });
    fake.insert('activeConfiguration', { id: 1, chunkConfigurationId: 'cfg-s', embeddingConfigurationId: 'emb-e5', retrievalMethod: 'hybrid', bm25Generation: 3, activatedAt: new Date('2026-10-20T00:00:00Z') });
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: 'u', title: 'T', documentType: 'procedure', language: 'hu', status: 'active', currentVersionId: 'v1' });
    const row = { id: 'f1', language: 'hu' as const, headingPath: [], text: 'text', programmes: [], documentType: 'procedure' as const, validFrom: null, validTo: null, tags: [], documentVersionId: 'v1' };
    fake.insert('chunk', { ...row, chunkConfigurationId: 'cfg-f' });
    const table = new Map<string, { configurationId: string; vector: string }>();
    table.set('f1', { configurationId: 'cfg-f', vector: '[0]' });
    fake.vectors.set(vectorTableName('e5_large'), table);
    const result = await activateConfiguration(fake.db, { configuration: 'fixed-384-0', method: 'dense', filesDir, now: () => NOW });
    expect(result).toMatchObject({ chunkConfiguration: 'fixed-384-0', method: 'dense', generation: null, chunks: 1, vectors: 1 });
  });

  it('refuses while a served chunk has no vector or the index file does not hold the served chunks, and changes nothing', async () => {
    const missingVector = setup({ vectors: 1 });
    await expect(activateConfiguration(missingVector.fake.db, { configuration: 'fixed-256-64', filesDir: missingVector.filesDir })).rejects.toThrow(/2 chunks .* but 1 vectors/u);
    expect(missingVector.fake.tables.activeConfiguration[0]).toMatchObject({ chunkConfigurationId: 'cfg-s', bm25Generation: 3 });

    const staleIndex = setup({ indexed: ['f1'] });
    await expect(activateConfiguration(staleIndex.fake.db, { configuration: 'fixed-256-64', filesDir: staleIndex.filesDir })).rejects.toThrow(/holds 1 chunks, the served versions 2/u);

    const noFile = setup();
    await expect(activateConfiguration(noFile.fake.db, { configuration: 'fixed-256-64', generation: 1, filesDir: noFile.filesDir })).rejects.toThrow(/does not exist/u);
    await expect(activateConfiguration(noFile.fake.db, { configuration: 'fixed-256-64', generation: 7, filesDir: noFile.filesDir })).rejects.toThrow(/no BM25 index generation 7/u);
    await expect(activateConfiguration(noFile.fake.db, { configuration: 'structure-512-64', filesDir: noFile.filesDir })).rejects.toThrow(/has no BM25 index generation/u);
    await expect(activateConfiguration(noFile.fake.db, { configuration: 'unknown', filesDir: noFile.filesDir })).rejects.toThrow(/no chunk configuration/u);
  });
});
