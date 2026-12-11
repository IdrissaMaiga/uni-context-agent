import type { NextRequest } from 'next/server';
import { readProjectEnv } from '@rag/shared';
import { DATABASE_UNAVAILABLE } from '../../../../lib/http.ts';
import { ACCESS_COOKIE } from '../../../../lib/auth/cookies.ts';
import { verifyAccessToken } from '../../../../lib/auth/tokens.ts';
import { authConfig } from '../../../../lib/config.ts';
import { db } from '../../../../lib/db.ts';
import { answerOwnFile, contentDisposition, downloadName, readOwnFile, viewerOf } from '../../../../lib/sources/own-file.ts';

// GET /sources/:id/file (architecture.md, Section 5.1): the stored original of an uploaded file or
// a pasted text, under the address the system gave it, which answers, the public API and the
// passage links cite. Served inline with its type and an ETag; a public source to anyone and
// cached, an internal one to a signed-in account only and never cached (a request without a valid
// access token goes through the refresh route, which brings a signed-in browser back here and
// answers 404 to a visitor without a session). An HTML file is
// sandboxed, so a script inside an uploaded page never runs on this site's origin.
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const notFound = () => new Response('No source has this address.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return notFound();
  const filesDir = readProjectEnv().FILES_DIR;
  if (!filesDir) return notFound();
  const claims = await verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret);
  let answer;
  try {
    answer = await answerOwnFile(db(), id, viewerOf(claims), `/sources/${id}/file`);
  } catch {
    return new Response(DATABASE_UNAVAILABLE, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  if (answer.kind === 'refresh') return new Response(null, { status: 303, headers: { location: answer.location, 'cache-control': 'no-store' } });
  if (answer.kind === 'none') return notFound();
  const file = answer.file;
  const etag = `"${file.contentHash}"`;
  const headers: Record<string, string> = {
    'content-type': file.mimeType,
    'content-disposition': contentDisposition(downloadName(file)),
    etag,
    'x-content-type-options': 'nosniff',
    'cache-control': file.isPublic ? 'public, max-age=3600' : 'private, no-store',
    ...(file.mimeType.startsWith('text/html') && { 'content-security-policy': 'sandbox' })
  };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  let bytes: Uint8Array;
  try {
    bytes = readOwnFile(filesDir, file);
  } catch {
    return notFound();
  }
  return new Response(bytes as Uint8Array<ArrayBuffer>, { status: 200, headers });
}
