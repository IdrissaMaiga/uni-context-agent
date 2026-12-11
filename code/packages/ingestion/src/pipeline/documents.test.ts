import { describe, expect, it } from 'vitest';
import { createFakeDb } from './__fixtures__/fake-db.ts';
import { ConcurrentEditError, writeDocumentGuarded } from './documents.ts';
import { applyDerivedMetadata } from './metadata.ts';

// Writes of the worker under the document's version (D8): an administrator's change committed
// between the read and the write is seen and never overwritten

function seed() {
  const fake = createFakeDb();
  fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: 'u', title: 'Old', documentType: 'procedure', language: 'hu', status: 'active', version: 3 });
  return fake;
}

describe('writeDocumentGuarded', () => {
  it('writes under the version it read and raises it', async () => {
    const fake = seed();
    const written = await writeDocumentGuarded(fake.db, 'doc', () => ({ status: 'missing' }));
    expect(written).toMatchObject({ status: 'missing', version: 4 });
    expect(fake.tables.document[0]).toMatchObject({ status: 'missing', version: 4 });
  });

  it('reads again after a concurrent change and decides again', async () => {
    const fake = seed();
    let calls = 0;
    const written = await writeDocumentGuarded(fake.db, 'doc', state => {
      calls++;
      // The first time, an administrator excludes the document between the read and the write
      if (calls === 1) Object.assign(fake.tables.document[0]!, { status: 'excluded', version: 4 });
      return state.status === 'active' ? { status: 'missing' } : null;
    });
    expect(calls).toBe(2);
    expect(written).toBeNull();
    expect(fake.tables.document[0]).toMatchObject({ status: 'excluded', version: 4 });
  });

  it('gives up after three concurrent changes', async () => {
    const fake = seed();
    await expect(
      writeDocumentGuarded(fake.db, 'doc', () => {
        fake.tables.document[0]!.version = (fake.tables.document[0]!.version as number) + 1;
        return { status: 'missing' };
      })
    ).rejects.toThrow(ConcurrentEditError);
  });

  it('keeps a field an administrator locked while the derivation ran', async () => {
    const fake = seed();
    let first = true;
    const original = fake.db.document.findUnique.bind(fake.db.document);
    (fake.db.document as unknown as { findUnique: unknown }).findUnique = async (args: Parameters<typeof original>[0]) => {
      const row = await original(args);
      if (first) {
        first = false;
        // The lock commits after the read
        Object.assign(fake.tables.document[0]!, { title: 'Edited', lockedFields: ['title'], version: 4 });
      }
      return row;
    };
    const outcome = await applyDerivedMetadata(fake.db, 'doc', { title: 'Derived', language: 'en' });
    expect(outcome).toEqual({ changed: ['language'], kept: ['title'] });
    expect(fake.tables.document[0]).toMatchObject({ title: 'Edited', language: 'en', version: 5 });
    expect(fake.tables.registryEvent[0]).toMatchObject({ action: 'edited', detail: { derived: { language: 'en' }, locked: ['title'] } });
  });
});
