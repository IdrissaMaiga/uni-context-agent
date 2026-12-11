import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Db } from '@rag/db';

// The addresses the system gives a source that has none of its own (architecture.md, Section 5.1):
// an uploaded file at /sources/<id>/file and a pasted text at /sources/<id>, where <id> is the
// source (document) id. Only those two kinds are served here, never a fetched page or a source of
// the evaluation's frozen set, which keep their university addresses. A public source is served to
// anyone. An internal one is served to every signed-in account, because the chat cites it to students
// (internal means only that the public API does not serve it, Section 6.6); to an anonymous visitor
// it does not exist. A version that is not served yet is shown to an administrator only.
//
// The two addresses are public paths, where the request proxy refreshes no session, and the refresh
// cookie is sent to the authentication routes only. So a request without a valid access token for
// anything but a public source goes through the refresh route in its not-found mode: a signed-in
// student whose 15-minute access token has expired comes back to the same address with a new one,
// and a visitor without a session gets the 404 of an address that does not exist. Every such
// address takes the same way, whether a source stands behind it or not, so the redirect tells an
// anonymous visitor nothing about which internal sources exist.

export type OwnFileViewer = 'administrator' | 'account' | 'anonymous';

export const viewerOf = (claims: { role: string } | null | undefined): OwnFileViewer => (!claims ? 'anonymous' : claims.role === 'administrator' ? 'administrator' : 'account');

export interface OwnFile {
  id: string;
  title: string;
  kind: 'upload' | 'text';
  language: 'hu' | 'en';
  isPublic: boolean;
  mimeType: string;
  contentHash: string;
  // Relative to FILES_DIR
  filePath: string;
}

const FROZEN = 'snapshot:';

// The query value of the refresh route that answers 404 instead of the login page when no session
// can be renewed (app/api/auth/refresh/route.ts)
export const REFRESH_OR_NOT_FOUND = 'not-found';

// What an address answers: the file, the refresh route first, or nothing
export type OwnFileAnswer = { kind: 'file'; file: OwnFile } | { kind: 'refresh'; location: string } | { kind: 'none' };

export async function answerOwnFile(db: Db, id: string, viewer: OwnFileViewer, path: string): Promise<OwnFileAnswer> {
  const file = await loadOwnFile(db, id, viewer);
  if (file) return { kind: 'file', file };
  if (viewer !== 'anonymous') return { kind: 'none' };
  return { kind: 'refresh', location: `/api/auth/refresh?next=${encodeURIComponent(path)}&otherwise=${REFRESH_OR_NOT_FOUND}` };
}

// Whether the refresh route answers 404 when no session can be renewed: in its not-found mode, for
// the addresses of own files only
export const refreshOrNotFound = (otherwise: string | null, next: string): boolean => otherwise === REFRESH_OR_NOT_FOUND && /^\/sources\/[^/?#]+(?:\/file)?$/u.test(next);

export async function loadOwnFile(db: Db, id: string, viewer: OwnFileViewer): Promise<OwnFile | null> {
  const administrator = viewer === 'administrator';
  const document = await db.document.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      language: true,
      isPublic: true,
      status: true,
      source: { select: { kind: true, location: true } },
      currentVersion: { select: { mimeType: true, contentHash: true, filePath: true } },
      versions: { orderBy: { version: 'desc' }, take: 1, select: { mimeType: true, contentHash: true, filePath: true } }
    }
  });
  if (!document) return null;
  const kind = document.source.kind;
  if ((kind !== 'upload' && kind !== 'text') || document.source.location.startsWith(FROZEN)) return null;
  if (!document.isPublic && viewer === 'anonymous') return null;
  // An administrator also sees a file that is not served yet (waiting for its parse, or excluded)
  const served = document.status === 'active' || document.status === 'missing';
  const version = document.currentVersion ?? (administrator ? document.versions[0] : undefined);
  if (!version || (!served && !administrator)) return null;
  return { id: document.id, title: document.title, kind, language: document.language, isPublic: document.isPublic, ...version };
}

// The bytes of the stored original, refusing a path outside the data volume
export function readOwnFile(filesDir: string, file: OwnFile): Uint8Array {
  const root = resolve(filesDir);
  const absolute = resolve(root, file.filePath);
  if (!absolute.startsWith(root + sep)) throw new Error('the stored path leaves the data volume');
  return readFileSync(absolute);
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/html': 'html',
  'text/plain': 'txt',
  'text/markdown': 'md'
};

// The file name of the Content-Disposition: the title in plain characters, with the extension of its type
export function downloadName(file: Pick<OwnFile, 'title' | 'mimeType'>): string {
  const extension = EXTENSIONS[file.mimeType.split(';')[0]!.trim().toLowerCase()] ?? 'bin';
  const stem = file.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 120) || 'source';
  return `${stem}.${extension}`;
}

export function contentDisposition(name: string): string {
  const ascii = name.normalize('NFKD').replace(/[^\x20-\x7e]/gu, '').replace(/["\\]/gu, '') || 'source';
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
