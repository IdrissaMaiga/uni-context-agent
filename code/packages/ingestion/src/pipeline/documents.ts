import type { DocumentStatus, Prisma } from '@rag/db';
import type { Client } from './types.ts';

// Writes of the fetcher and the worker to a Document row (architecture.md, Sections 3.2, 4.1 and
// 5.1). The administrator edits a document under its version (optimistic concurrency, If-Match), so
// the fetcher writes under it too: it reads the row, decides what to write from what it read (the
// status, the locked fields), and updates only while the version is still the one it read, raising
// it. An exclusion or a lock that an administrator committed in between makes the update miss; the
// row is read again and the decision taken again, so the administrator's change is never
// overwritten, and the administrator's ETag goes stale whenever the fetcher changed the row.

export interface DocumentState {
  id: string;
  sourceId: string;
  status: DocumentStatus;
  version: number;
  lockedFields: string[];
  title: string;
  documentType: string;
  programmes: string[];
  language: string;
  validFrom: Date | null;
  validTo: Date | null;
}

export const DOCUMENT_STATE_SELECT = {
  id: true,
  sourceId: true,
  status: true,
  version: true,
  lockedFields: true,
  title: true,
  documentType: true,
  programmes: true,
  language: true,
  validFrom: true,
  validTo: true
} as const;

export const MAX_WRITE_ATTEMPTS = 3;

export class ConcurrentEditError extends Error {}

// Writes what `decide` returns for the row as read, under its version; null from `decide` writes
// nothing. Returns the state written (with its new version), or null when nothing was written.
export async function writeDocumentGuarded(
  db: Client,
  documentId: string,
  decide: (document: DocumentState) => Prisma.DocumentUpdateManyMutationInput | null
): Promise<DocumentState | null> {
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    const document = (await db.document.findUnique({ where: { id: documentId }, select: DOCUMENT_STATE_SELECT })) as DocumentState | null;
    if (!document) return null;
    const data = decide(document);
    if (!data) return null;
    const version = document.version + 1;
    const { count } = await db.document.updateMany({ where: { id: documentId, version: document.version }, data: { ...data, version } });
    if (count === 1) return { ...document, ...(data as Partial<DocumentState>), version };
  }
  throw new ConcurrentEditError(`document ${documentId} changed ${MAX_WRITE_ATTEMPTS} times while the worker wrote it; the write is left to the next run`);
}
