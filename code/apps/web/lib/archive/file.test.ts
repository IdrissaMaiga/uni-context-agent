import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveFile } from './file.ts';

// The source archive address: a plain zip name inside <FILES_DIR>/archive/, nothing else

function filesDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'archive-'));
  mkdirSync(join(dir, 'archive'));
  writeFileSync(join(dir, 'archive', 'thesis-source-k3x9.zip'), 'PK');
  writeFileSync(join(dir, 'secret.zip'), 'PK');
  mkdirSync(join(dir, 'archive', 'folder.zip'));
  return dir;
}

describe('archiveFile', () => {
  it('finds a zip in the archive folder, with its size', () => {
    const dir = filesDir();
    expect(archiveFile(dir, 'thesis-source-k3x9.zip')).toEqual({ path: join(dir, 'archive', 'thesis-source-k3x9.zip'), size: 2 });
  });

  it('refuses names that could leave the folder or are not a zip', () => {
    const dir = filesDir();
    for (const name of ['../secret.zip', '..', '.hidden.zip', 'a/b.zip', 'a\\b.zip', 'notes.txt', 'thesis-source-k3x9.zip.txt', '%2e%2e.zip', `${'a'.repeat(130)}.zip`]) {
      expect(archiveFile(dir, name), name).toBeNull();
    }
  });

  it('answers null for a missing file and for a folder', () => {
    const dir = filesDir();
    expect(archiveFile(dir, 'missing.zip')).toBeNull();
    expect(archiveFile(dir, 'folder.zip')).toBeNull();
  });
});
