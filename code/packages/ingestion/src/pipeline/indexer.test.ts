import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readIndexFile } from '@rag/retrieval';
import { describe, expect, it } from 'vitest';
import { createFakeDb, type FakeDb } from './__fixtures__/fake-db.ts';
import { insertVectorsSql, vectorText } from './embed.ts';
import { bm25Directory } from './files.ts';
import { buildIndex, indexableChunk, servedVersionIds } from './indexer.ts';
import { switchVersions, verifyCounts } from './switch.ts';

const CFG = 'cfg-structure';
const OTHER = 'cfg-fixed';

function chunk(fake: FakeDb, id: string, versionId: string, text: string, configurationId = CFG) {
  fake.insert('chunk', { id, documentVersionId: versionId, chunkConfigurationId: configurationId, chunkIndex: 0, text, tokenCount: 10, contentHash: id, headingPath: ['Heading'], sectionNumber: null, page: null, bodyStart: 0, bodyEnd: text.length, language: 'hu', programmes: [], documentType: 'regulation', validFrom: new Date('2026-09-01T00:00:00Z'), validTo: null, tags: ['exams'] });
}

// Two served documents, one excluded, with chunks of the current versions and of a pending version
function seed(fake: FakeDb) {
  fake.insert('document', { id: 'd1', sourceId: 's', canonicalUrl: 'u1', title: 'A', documentType: 'regulation', language: 'hu', status: 'active', currentVersionId: 'd1v1' });
  fake.insert('document', { id: 'd2', sourceId: 's', canonicalUrl: 'u2', title: 'B', documentType: 'regulation', language: 'hu', status: 'missing', currentVersionId: 'd2v1' });
  fake.insert('document', { id: 'd3', sourceId: 's', canonicalUrl: 'u3', title: 'C', documentType: 'regulation', language: 'hu', status: 'excluded', currentVersionId: 'd3v1' });
  for (const [id, documentId, version] of [['d1v1', 'd1', 1], ['d1v2', 'd1', 2], ['d2v1', 'd2', 1], ['d3v1', 'd3', 1]] as const) {
    fake.insert('documentVersion', { id, documentId, version, contentHash: id, filePath: `documents/${id}/original.html`, mimeType: 'text/html', parseStatus: 'parsed' });
  }
  chunk(fake, 'c-d1v1-a', 'd1v1', 'A vizsgaidőszak kezdete');
  chunk(fake, 'c-d1v1-b', 'd1v1', 'A vizsgára jelentkezés');
  chunk(fake, 'c-d1v2-a', 'd1v2', 'A vizsgaidőszak új kezdete');
  chunk(fake, 'c-d2v1-a', 'd2v1', 'Beiratkozás');
  chunk(fake, 'c-d3v1-a', 'd3v1', 'Kizárt dokumentum');
  chunk(fake, 'c-other', 'd1v1', 'Más konfiguráció', OTHER);
  fake.insert('activeConfiguration', { id: 1, chunkConfigurationId: CFG, embeddingConfigurationId: 'emb', retrievalMethod: 'hybrid', contextTokenBudget: 3000, candidates: 30, rrfK: 10, bm25Generation: 0 });
}

async function insertVectors(fake: FakeDb, ids: string[], configurationId = CFG) {
  await fake.db.$executeRawUnsafe(insertVectorsSql('chunk_embedding_e5_large', 'vector(2)'), ids, configurationId, ids.map(() => vectorText([0.5, 0.5])));
}

describe('buildIndex', () => {
  it('indexes the chunks of the current versions of served documents under the next generation, sorted by id', async () => {
    const fake = createFakeDb();
    seed(fake);
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    expect(await servedVersionIds(fake.db)).toEqual(['d1v1', 'd2v1']);

    const first = await buildIndex(fake.db, { id: CFG, name: 'structure-512-64' }, { filesDir });
    expect(first).toMatchObject({ generation: 1, chunks: 3, versionIds: ['d1v1', 'd2v1'] });
    expect(existsSync(join(bm25Directory(filesDir), 'bm25-structure-512-64-1.idx'))).toBe(true);
    const index = readIndexFile(bm25Directory(filesDir), 'structure-512-64', 1);
    expect(index.chunks.map(c => c.id)).toEqual(['c-d1v1-a', 'c-d1v1-b', 'c-d2v1-a']);
    expect(index.chunks[0]!.filters).toEqual({ programmes: [], documentType: 'regulation', validFrom: '2026-09-01', validTo: null, language: 'hu', tags: ['exams'], documentVersionId: 'd1v1' });

    const second = await buildIndex(fake.db, { id: CFG, name: 'structure-512-64' }, { filesDir });
    expect(second.generation).toBe(2);
  });

  it('takes a pending version in place of the current one of its document', async () => {
    const fake = createFakeDb();
    seed(fake);
    const filesDir = mkdtempSync(join(tmpdir(), 'files-'));
    const result = await buildIndex(fake.db, { id: CFG, name: 'structure-512-64' }, { filesDir, pending: [{ documentId: 'd1', versionId: 'd1v2' }] });
    expect(result.versionIds).toEqual(['d1v2', 'd2v1']);
    expect(readIndexFile(bm25Directory(filesDir), 'structure-512-64', 1).chunks.map(c => c.id)).toEqual(['c-d1v2-a', 'c-d2v1-a']);
  });

  it('builds the record of a chunk from the fields the row holds', () => {
    const record = indexableChunk({ id: 'c', language: 'en', headingPath: ['H'], text: 'body', programmes: ['P'], documentType: 'calendar', validFrom: null, validTo: new Date('2027-01-31T00:00:00Z'), tags: [], documentVersionId: 'v' });
    expect(record).toEqual({ chunkId: 'c', language: 'en', text: 'H\nbody', filters: { programmes: ['P'], documentType: 'calendar', validFrom: null, validTo: '2027-01-31', language: 'en', tags: [], documentVersionId: 'v' } });
  });
});

describe('switchVersions', () => {
  it('refuses to switch while the vector count differs from the chunk count', async () => {
    const fake = createFakeDb();
    seed(fake);
    await insertVectors(fake, ['c-d1v1-a']);
    expect(await verifyCounts(fake.db, { chunkConfigurationId: CFG, embeddingConfiguration: 'e5_large', versionIds: ['d1v1', 'd2v1'] })).toEqual({ chunks: 3, vectors: 1 });
    await expect(switchVersions(fake.db, { chunkConfigurationId: CFG, embeddingConfiguration: 'e5_large', generation: 1, versionIds: ['d1v1', 'd2v1'] })).rejects.toThrow(/3 chunks but 1 vectors/);
    expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(0);
  });

  it('marks the pending version current, the old one superseded, and writes the generation of the active configuration', async () => {
    const fake = createFakeDb({ now: () => new Date('2026-10-19T10:00:00Z') });
    seed(fake);
    await insertVectors(fake, ['c-d1v2-a', 'c-d2v1-a']);
    const result = await switchVersions(fake.db, { chunkConfigurationId: CFG, embeddingConfiguration: 'e5_large', generation: 4, versionIds: ['d1v2', 'd2v1'], pending: [{ documentId: 'd1', versionId: 'd1v2' }], now: fake.now });
    expect(result).toEqual({ chunks: 2, vectors: 2, switched: 1, superseded: 1, activeGeneration: 4 });
    expect(fake.tables.document.find(row => row.id === 'd1')!.currentVersionId).toBe('d1v2');
    expect(fake.tables.documentVersion.find(row => row.id === 'd1v1')!.supersededAt).toEqual(new Date('2026-10-19T10:00:00Z'));
    expect(fake.tables.documentVersion.find(row => row.id === 'd1v2')!.supersededAt).toBeNull();
    expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(4);
  });

  it('leaves the active row alone for a build of another chunk configuration', async () => {
    const fake = createFakeDb();
    seed(fake);
    await insertVectors(fake, ['c-other'], OTHER);
    const result = await switchVersions(fake.db, { chunkConfigurationId: OTHER, embeddingConfiguration: 'e5_large', generation: 2, versionIds: ['d1v1', 'd2v1'] });
    expect(result).toEqual({ chunks: 1, vectors: 1, switched: 0, superseded: 0, activeGeneration: null });
    expect(fake.tables.activeConfiguration[0]!.bm25Generation).toBe(0);
  });
});
