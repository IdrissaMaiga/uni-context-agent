import { describe, expect, it } from 'vitest';
import { memoryModuleLinkStore, memorySettingsStore } from './memory-stores.ts';
import { DEFAULT_SETTINGS, etagOf, ifMatchVersion } from './settings.ts';

// The ETag of the settings, the If-Match parse, and the behaviour of the stores the handlers rely on

describe('settings version', () => {
  it('reflects the version in a strong ETag and reads it back from If-Match', () => {
    expect(etagOf(3)).toBe('"3"');
    expect(ifMatchVersion('"3"')).toBe(3);
    expect(ifMatchVersion('W/"3"')).toBe(3);
    expect(ifMatchVersion(' 3 ')).toBe(3);
    expect(ifMatchVersion('*')).toBeNull();
    expect(ifMatchVersion(null)).toBeNull();
    expect(ifMatchVersion('')).toBeNull();
    expect(ifMatchVersion('"abc"')).toBeNull();
  });
});

describe('memory settings store', () => {
  it('creates the defaults once and applies an update only on the expected version', async () => {
    const { store } = memorySettingsStore(() => new Date('2026-10-19T08:00:00Z'));
    const first = await store.getOrCreate('u1');
    expect(first).toMatchObject({ userId: 'u1', ...DEFAULT_SETTINGS });
    expect(await store.getOrCreate('u1')).toEqual(first);

    const at = new Date('2026-10-19T09:00:00Z');
    expect(await store.update('u1', 2, { programme: 'x' }, at)).toBeNull();
    expect(await store.update('u2', 1, { programme: 'x' }, at)).toBeNull();
    const updated = await store.update('u1', 1, { programme: 'MI-BSc', programmeOrigin: 'manual' }, at);
    expect(updated).toMatchObject({ programme: 'MI-BSc', version: 2, updatedAt: at });
    expect(await store.update('u1', 1, { programme: 'late' }, at)).toBeNull();
    expect((await store.getOrCreate('u1')).version).toBe(2);
  });
});

describe('memory module link store', () => {
  it('keeps one row per user and module, and changes the status of an existing row only', async () => {
    const { store } = memoryModuleLinkStore();
    const at = new Date('2026-10-19T08:00:00Z');
    await store.update('u1', 'neptun', { status: 'expired' });
    expect(await store.list('u1')).toEqual([]);

    await store.upsert('u1', { module: 'neptun', status: 'active', scopes: ['programme'], linkedAt: at, lastRefreshedAt: at, expiresAt: null });
    await store.upsert('u1', { module: 'neptun', status: 'active', scopes: ['programme', 'exams'], linkedAt: at, lastRefreshedAt: at, expiresAt: null });
    await store.upsert('u2', { module: 'neptun', status: 'active', scopes: ['grades'], linkedAt: at, lastRefreshedAt: null, expiresAt: null });
    expect(await store.list('u1')).toEqual([{ module: 'neptun', status: 'active', scopes: ['programme', 'exams'], linkedAt: at, lastRefreshedAt: at, expiresAt: null }]);

    await store.update('u1', 'neptun', { status: 'unlinked' });
    expect((await store.list('u1'))[0]?.status).toBe('unlinked');
    expect((await store.list('u2'))[0]?.status).toBe('active');
  });
});
