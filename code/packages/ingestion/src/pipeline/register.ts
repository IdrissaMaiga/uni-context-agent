import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db } from '@rag/db';
import { SNAPSHOT_SOURCE_NAME, type Snapshot, type SnapshotEntry } from '../snapshot/index.ts';
import { hasBlocks, writeBlocks, writeOriginal } from './files.ts';
import { dateOf, FETCHER_ACTOR, type Client } from './types.ts';

// Stage 1 of the pipeline over the frozen snapshot (architecture.md, Sections 4.1, 5.1 and 5.2):
// the source, document and document version rows of every snapshot document, the original file
// and the parsed blocks on the data volume, the stored OCR transcription of every page the dump
// flags, and the language-version links. Registration is idempotent: a second run finds every
// version by (document, content hash) and changes nothing.

export const UNKNOWN_OCR = 'unknown';

export interface RegisterOptions {
  filesDir: string;
  // The OCR model and upstream provider recorded on the stored transcriptions (OCR_MODEL and
  // OCR_PROVIDER of the environment); "unknown" when unset
  ocr?: { model?: string | undefined; provider?: string | undefined } | undefined;
  now?: () => Date;
}

export interface RegisterResult {
  sourceId: string;
  sourceCreated: boolean;
  documentsCreated: number;
  versionsCreated: number;
  unchanged: number;
  transcriptionsStored: number;
  languageLinks: number;
  // Every version of the snapshot, new or found
  versions: Array<{ id: string; file: string; documentId: string; versionId: string; created: boolean }>;
}

async function ensureSource(db: Client, snapshot: Snapshot): Promise<{ id: string; created: boolean }> {
  const existing = await db.source.findFirst({ where: { name: SNAPSHOT_SOURCE_NAME }, select: { id: true } });
  if (existing) return { id: existing.id, created: false };
  const id = randomUUID();
  await db.source.create({
    data: {
      id,
      name: SNAPSHOT_SOURCE_NAME,
      kind: 'upload',
      location: `snapshot:${snapshot.frozen}:sha256:${snapshot.checksum}`,
      checkInterval: null,
      reviewPolicy: 'auto',
      enabled: false
    }
  });
  await db.registryEvent.create({
    data: { subject: 'source', subjectId: id, sourceId: id, actor: FETCHER_ACTOR, action: 'created', detail: { name: SNAPSHOT_SOURCE_NAME, frozen: snapshot.frozen, checksum: snapshot.checksum, manifest: snapshot.manifestPath } }
  });
  return { id, created: true };
}

async function ensureDocument(db: Client, sourceId: string, entry: SnapshotEntry): Promise<{ id: string; currentVersionId: string | null; created: boolean }> {
  const existing = await db.document.findFirst({ where: { sourceId, canonicalUrl: entry.meta.url }, select: { id: true, currentVersionId: true } });
  if (existing) return { ...existing, created: false };
  const id = randomUUID();
  await db.document.create({
    data: {
      id,
      sourceId,
      canonicalUrl: entry.meta.url,
      title: entry.meta.title,
      documentType: entry.meta.documentType,
      programmes: entry.meta.programmes,
      language: entry.meta.language,
      validFrom: dateOf(entry.meta.validFrom),
      validTo: dateOf(entry.meta.validTo),
      status: 'active',
      lockedFields: []
    }
  });
  await db.registryEvent.create({
    data: { subject: 'document', subjectId: id, sourceId, actor: FETCHER_ACTOR, action: 'created', detail: { inventoryId: entry.id, file: entry.file, url: entry.meta.url } }
  });
  return { id, currentVersionId: null, created: true };
}

export async function registerSnapshot(db: Db, snapshot: Snapshot, options: RegisterOptions): Promise<RegisterResult> {
  const now = options.now ?? (() => new Date());
  const ocrModel = options.ocr?.model || UNKNOWN_OCR;
  const ocrProvider = options.ocr?.provider || UNKNOWN_OCR;
  const source = await ensureSource(db, snapshot);
  const result: RegisterResult = {
    sourceId: source.id,
    sourceCreated: source.created,
    documentsCreated: 0,
    versionsCreated: 0,
    unchanged: 0,
    transcriptionsStored: 0,
    languageLinks: 0,
    versions: []
  };
  const documentByFile = new Map<string, string>();

  for (const entry of snapshot.entries) {
    const document = await ensureDocument(db, source.id, entry);
    if (document.created) result.documentsCreated++;
    documentByFile.set(entry.file, document.id);

    const found = await db.documentVersion.findFirst({ where: { documentId: document.id, contentHash: entry.sha256 }, select: { id: true } });
    if (found) {
      // The blocks are rewritten only when the data volume lost them
      if (!hasBlocks(options.filesDir, found.id)) writeBlocks(options.filesDir, found.id, entry.parsed);
      result.unchanged++;
      result.versions.push({ id: entry.id, file: entry.file, documentId: document.id, versionId: found.id, created: false });
      continue;
    }

    const latest = await db.documentVersion.findFirst({ where: { documentId: document.id }, orderBy: { version: 'desc' }, select: { version: true } });
    const versionId = randomUUID();
    const filePath = writeOriginal(options.filesDir, versionId, entry.mimeType, readFileSync(entry.absolutePath));
    writeBlocks(options.filesDir, versionId, entry.parsed);
    await db.documentVersion.create({
      data: {
        id: versionId,
        documentId: document.id,
        version: (latest?.version ?? 0) + 1,
        contentHash: entry.sha256,
        filePath,
        mimeType: entry.mimeType,
        pageCount: entry.pageCount,
        ocrPages: entry.ocrPages,
        parseWarnings: entry.parsed.warnings,
        fetchedAt: now(),
        parseStatus: 'parsed'
      }
    });
    if (entry.ocrTranscriptions.length > 0) {
      await db.ocrTranscription.createMany({
        data: entry.ocrTranscriptions.map(page => ({ documentVersionId: versionId, page: page.page, model: ocrModel, provider: ocrProvider, text: page.text }))
      });
      result.transcriptionsStored += entry.ocrTranscriptions.length;
    }
    // The first version of a document is served at once; a later one waits for the switch
    if (!document.currentVersionId) await db.document.update({ where: { id: document.id }, data: { currentVersionId: versionId } });
    await db.registryEvent.create({
      data: {
        subject: 'document',
        subjectId: document.id,
        sourceId: source.id,
        actor: FETCHER_ACTOR,
        action: document.created ? 'uploaded' : 'changed',
        detail: { versionId, version: (latest?.version ?? 0) + 1, contentHash: entry.sha256, file: entry.file, snapshot: snapshot.frozen }
      }
    });
    result.versionsCreated++;
    result.versions.push({ id: entry.id, file: entry.file, documentId: document.id, versionId, created: true });
  }

  // The language-version link is stored on the document that names its partner (Section 4.1)
  for (const entry of snapshot.entries) {
    const partnerFile = entry.meta.languageVersionOf;
    if (!partnerFile) continue;
    const documentId = documentByFile.get(entry.file)!;
    const partnerId = documentByFile.get(partnerFile);
    if (!partnerId) throw new Error(`${entry.file} names ${partnerFile} as its other language version, which was not registered`);
    const current = await db.document.findUniqueOrThrow({ where: { id: documentId }, select: { languageVersionId: true } });
    if (current.languageVersionId === partnerId) continue;
    await db.document.update({ where: { id: documentId }, data: { languageVersionId: partnerId } });
    result.languageLinks++;
  }
  return result;
}
