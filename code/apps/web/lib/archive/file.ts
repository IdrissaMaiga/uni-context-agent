import { statSync } from 'node:fs';
import { join } from 'node:path';

// The source archive supplied with the thesis, served from the data volume: a zip placed by hand in
// <FILES_DIR>/archive/ is downloadable under /archive/<name>. Only a plain file name ending in
// .zip is accepted, so no request can reach a path outside that folder.
export const ARCHIVE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.zip$/u;

export function archiveFile(filesDir: string, name: string): { path: string; size: number } | null {
  if (name.length > 128 || !ARCHIVE_NAME.test(name)) return null;
  const path = join(filesDir, 'archive', name);
  try {
    const stat = statSync(path);
    return stat.isFile() ? { path, size: stat.size } : null;
  } catch {
    return null;
  }
}
