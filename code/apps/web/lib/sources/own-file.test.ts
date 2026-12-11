import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db } from '@rag/db';
import { describe, expect, it } from 'vitest';
import { answerOwnFile, contentDisposition, downloadName, loadOwnFile, readOwnFile, refreshOrNotFound, viewerOf, type OwnFile } from './own-file.ts';

// The addresses the system gives uploaded files and pasted texts: who may read them, and the
// file name they are served under

function fakeDb(row: Record<string, unknown> | null): Db {
  return { document: { findUnique: async () => row } } as unknown as Db;
}

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'd1',
  title: 'Ösztöndíjszabályzat 2026',
  language: 'hu',
  isPublic: true,
  status: 'active',
  source: { kind: 'upload', location: 'https://agent.example/sources/d1/file' },
  currentVersion: { mimeType: 'application/pdf', contentHash: 'a'.repeat(64), filePath: 'documents/v1/original.pdf' },
  versions: [{ mimeType: 'application/pdf', contentHash: 'b'.repeat(64), filePath: 'documents/v2/original.pdf' }],
  ...overrides
});

describe('the own file of a source', () => {
  it('serves a public upload to anyone and an internal one to every signed-in account, never to an anonymous visitor', async () => {
    expect(await loadOwnFile(fakeDb(row()), 'd1', 'anonymous')).toMatchObject({ kind: 'upload', filePath: 'documents/v1/original.pdf' });
    expect(await loadOwnFile(fakeDb(row({ isPublic: false })), 'd1', 'anonymous')).toBeNull();
    // A student follows the chat's citation of an internal source
    expect(await loadOwnFile(fakeDb(row({ isPublic: false })), 'd1', 'account')).toMatchObject({ isPublic: false });
    expect(await loadOwnFile(fakeDb(row({ isPublic: false })), 'd1', 'administrator')).toMatchObject({ isPublic: false });
    expect([viewerOf(null), viewerOf({ role: 'student' }), viewerOf({ role: 'administrator' })]).toEqual(['anonymous', 'account', 'administrator']);
  });

  it('never serves a fetched page or a source of the evaluation set, and shows a version not served yet to an administrator only', async () => {
    expect(await loadOwnFile(fakeDb(row({ source: { kind: 'page', location: 'https://uni-obuda.hu/x' } })), 'd1', 'administrator')).toBeNull();
    expect(await loadOwnFile(fakeDb(row({ source: { kind: 'upload', location: 'snapshot:2026-10-15:sha256:x' } })), 'd1', 'administrator')).toBeNull();
    const waiting = row({ currentVersion: null, status: 'active' });
    expect(await loadOwnFile(fakeDb(waiting), 'd1', 'anonymous')).toBeNull();
    expect(await loadOwnFile(fakeDb(waiting), 'd1', 'account')).toBeNull();
    expect(await loadOwnFile(fakeDb(waiting), 'd1', 'administrator')).toMatchObject({ filePath: 'documents/v2/original.pdf' });
    expect(await loadOwnFile(fakeDb(null), 'd1', 'administrator')).toBeNull();
  });

  it('sends a request without a session for anything but a public source through the refresh route in its not-found mode', async () => {
    const refresh = { kind: 'refresh', location: `/api/auth/refresh?next=${encodeURIComponent('/sources/d1/file')}&otherwise=not-found` };
    // A student whose access token has expired comes back with a new one; an internal source and
    // an unknown address take the same way, so the redirect does not tell which sources exist
    expect(await answerOwnFile(fakeDb(row({ isPublic: false })), 'd1', 'anonymous', '/sources/d1/file')).toEqual(refresh);
    expect(await answerOwnFile(fakeDb(null), 'd1', 'anonymous', '/sources/d1/file')).toEqual(refresh);
    expect(await answerOwnFile(fakeDb(row()), 'd1', 'anonymous', '/sources/d1/file')).toMatchObject({ kind: 'file', file: { isPublic: true } });
    expect(await answerOwnFile(fakeDb(row({ isPublic: false })), 'd1', 'account', '/sources/d1')).toMatchObject({ kind: 'file' });
    // A signed-in account is not sent round again: an address it may not read does not exist
    expect(await answerOwnFile(fakeDb(null), 'd1', 'account', '/sources/d1')).toEqual({ kind: 'none' });
  });

  it('answers 404 from the refresh route only for the addresses of own files in the not-found mode', () => {
    expect(refreshOrNotFound('not-found', '/sources/d1/file')).toBe(true);
    expect(refreshOrNotFound('not-found', '/sources/d1')).toBe(true);
    expect(refreshOrNotFound(null, '/sources/d1')).toBe(false);
    expect(refreshOrNotFound('not-found', '/chat')).toBe(false);
    expect(refreshOrNotFound('not-found', '/sources/d1/file?x=1')).toBe(false);
  });

  it('names the file by its title and type, and stays inside the data volume', () => {
    expect(downloadName({ title: 'Ösztöndíj: "2026"/27', mimeType: 'application/pdf' })).toBe('Ösztöndíj 2026 27.pdf');
    expect(downloadName({ title: 'Notice', mimeType: 'text/markdown; charset=utf-8' })).toBe('Notice.md');
    expect(contentDisposition('Ösztöndíj.pdf')).toBe(`inline; filename="Osztondij.pdf"; filename*=UTF-8''${encodeURIComponent('Ösztöndíj.pdf')}`);
    const dir = mkdtempSync(join(tmpdir(), 'own-'));
    mkdirSync(join(dir, 'documents', 'v1'), { recursive: true });
    writeFileSync(join(dir, 'documents', 'v1', 'original.txt'), 'text');
    const file = { filePath: 'documents/v1/original.txt' } as OwnFile;
    expect(new TextDecoder().decode(readOwnFile(dir, file))).toBe('text');
    expect(() => readOwnFile(dir, { filePath: '../outside.txt' } as OwnFile)).toThrow();
  });
});
