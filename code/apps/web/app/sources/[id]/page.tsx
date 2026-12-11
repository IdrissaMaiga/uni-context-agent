import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { readProjectEnv } from '@rag/shared';
import { currentClaims } from '../../../lib/auth/current.ts';
import { db } from '../../../lib/db.ts';
import { answerOwnFile, loadOwnFile, readOwnFile, viewerOf } from '../../../lib/sources/own-file.ts';
import './source-page.css';

// /sources/:id (architecture.md, Section 5.1): the readable page of a pasted text, under the
// address the system gave it; an uploaded file at this address goes to its file. A public source is
// shown to anyone, an internal one to a signed-in account only (the chat cites it to students); a
// request without a valid access token goes through the refresh route, which brings a signed-in
// browser back here and answers 404 to a visitor without a session.
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

async function load(id: string) {
  if (!UUID.test(id)) return null;
  const claims = await currentClaims();
  return loadOwnFile(db(), id, viewerOf(claims));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const file = await load((await params).id).catch(() => null);
  return { title: file?.title ?? 'Forrás', robots: { index: false } };
}

export default async function SourceTextPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const answer = await answerOwnFile(db(), id, viewerOf(await currentClaims()), `/sources/${id}`);
  if (answer.kind === 'refresh') redirect(answer.location);
  if (answer.kind === 'none') notFound();
  const file = answer.file;
  if (file.kind === 'upload') redirect(`/sources/${id}/file`);
  const filesDir = readProjectEnv().FILES_DIR;
  if (!filesDir) notFound();
  const text = new TextDecoder('utf-8').decode(readOwnFile(filesDir, file));
  const paragraphs = text.split(/\n\s*\n/u).map(part => part.trim()).filter(Boolean);
  return (
    <main id="main" className="source-text-page" lang={file.language}>
      <article>
        <h1>{file.title}</h1>
        {paragraphs.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </article>
    </main>
  );
}
