import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';
import { readProjectEnv } from '@rag/shared';
import { archiveFile } from '../../../lib/archive/file.ts';

// GET /archive/:name: the source archive supplied with the thesis, a zip that the author places in
// <FILES_DIR>/archive/ on the server. Public, because the thesis portal takes a link that opens
// without a login; the name is not listed anywhere, and the answer is kept out of search engines.
export const dynamic = 'force-dynamic';

const notFound = () => new Response('No archive has this address.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });

export async function GET(_request: NextRequest, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const filesDir = readProjectEnv().FILES_DIR;
  if (!filesDir) return notFound();
  const file = archiveFile(filesDir, name);
  if (!file) return notFound();
  const body = Readable.toWeb(createReadStream(file.path)) as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/zip',
      'content-length': String(file.size),
      'content-disposition': `attachment; filename="${name}"`,
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': 'no-store'
    }
  });
}
