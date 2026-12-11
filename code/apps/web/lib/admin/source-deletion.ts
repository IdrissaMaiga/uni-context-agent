import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import { vectorTableName, type Db, type DocumentStatus, type SourceKind } from '@rag/db';
import { attempt, change, failure, PRECONDITION_REQUIRED, respond, success, type AdminRouteDependencies } from './handlers.ts';
import { requestLogger } from '../log.ts';
import { expectedVersion, Id } from './request.ts';
import { isFrozenSource, SNAPSHOT_LOCATION_PREFIX } from './store.ts';

// The deletion of a source (architecture.md, Sections 3.1, 3.2, 4.1.1 and 5.6). The id is the one
// the source's page uses: a document, a website, or a registry entry waiting for its first fetch.
// A page, file, uploaded file or pasted text goes with the registry entry that brought it in; a
// website goes with every source found on it; a source found on a website goes alone (the website
// may find it again at its next check unless it is excluded instead). Everything stored for it goes
// in one transaction: the registry entry, the documents, their versions with their chunks, OCR
// transcriptions and guides (database cascades), their tags and jobs, and their vectors in every
// vector table, which no foreign key reaches. A whole-corpus index job is queued when a served
// source went, because the BM25 file is rebuilt from the served chunks by any index job (Section
// 5.6); until it switches, a ranked chunk that no longer exists is left out of the context. The
// files of the versions on the data volume are removed after the commit; one the web application
// cannot reach or remove is logged, the deletion still answers success, and the weekly cleanup
// removes it as a directory without a version row (Section 5.7). The answer cache of the public API
// is emptied after a deletion.
// A source of the frozen evaluation snapshot is never deleted: the page shows no button and the
// route refuses with 409. The change history keeps a `deleted` event that names what went.

export interface SourceDeletionPlan {
  // What the id names: a registry entry (with all its documents) or one document of a website
  scope: 'registry' | 'document';
  registryId: string;
  registryKind: SourceKind;
  name: string;
  documentIds: string[];
}

export type DeleteSourceOutcome =
  | { kind: 'deleted'; scope: 'registry' | 'document'; documents: number; versionIds: string[]; jobId: string | null; parentId: string | null }
  | { kind: 'not_found' }
  | { kind: 'protected' }
  | { kind: 'stale'; version: number }
  | { kind: 'job_running'; jobId: string };

export const FROZEN_NOT_DELETED = 'This source is read-only because the evaluation uses it, so it is not deleted.';

export interface SourceDeletionStore {
  deleteSource(id: string, expectedVersion: number, actorId: string): Promise<DeleteSourceOutcome>;
}

export interface SourceDeletionDependencies extends Pick<AdminRouteDependencies, 'claims' | 'csrfValid' | 'sessionRole' | 'filesDir'> {
  deletion: SourceDeletionStore;
  // After a deletion: the answer cache of the public API is emptied, as after a change of tags or
  // visibility, since a cached answer may cite the source that went (Section 6.6)
  afterDeletion(): void;
  // The removal of the versions' directories; removeVersionFiles unless a test stands in for it
  removeFiles?(filesDir: string | null, versionIds: readonly string[]): void;
}

// The directories of the versions on the data volume (packages/ingestion, files.ts: documents/<version id>)
export function removeVersionFiles(filesDir: string | null, versionIds: readonly string[]): void {
  if (!filesDir) return;
  for (const versionId of versionIds) {
    if (!/^[0-9a-f-]{36}$/u.test(versionId)) continue;
    rmSync(join(filesDir, 'documents', versionId), { recursive: true, force: true });
  }
}

// DELETE /api/admin/sources/:id with If-Match (and POST /api/admin/sources/:id/delete from the form)
export async function deleteSource(request: NextRequest, id: string, deps: SourceDeletionDependencies): Promise<NextResponse> {
  const start = await change(request, deps);
  if (start instanceof NextResponse) return start;
  const { claims, post } = start;
  if (!Id.safeParse(id).success) return respond(post, failure('invalid', 400, 'Bad request', 'The source id must be a UUID.'));
  const expected = expectedVersion(request.headers.get('if-match'), post.fields.version);
  if (expected === null) return respond(post, failure('precondition_required', 428, 'Precondition required', PRECONDITION_REQUIRED));
  return attempt(post, async () => {
    const outcome = await deps.deletion.deleteSource(id, expected, claims.sub);
    switch (outcome.kind) {
      case 'not_found':
        return respond(post, failure('source_unknown', 404, 'Not found', 'No source has this id.'));
      case 'protected':
        return respond(post, failure('delete_protected', 409, 'Conflict', FROZEN_NOT_DELETED));
      case 'stale':
        return respond(post, failure('stale', 412, 'Precondition failed', `The source was changed since you read it; it is at version ${outcome.version} now. Reload it and try again.`));
      case 'job_running':
        return respond(post, failure('job_running', 409, 'Conflict', `A job of this source is running (${outcome.jobId}); delete it once the job has finished.`));
      case 'deleted': {
        // The transaction has committed, so the deletion has happened whatever the data volume
        // says: a file that cannot be removed now is logged and left to the weekly cleanup
        try {
          (deps.removeFiles ?? removeVersionFiles)(deps.filesDir, outcome.versionIds);
        } catch (error) {
          requestLogger(request).warn('version_files_not_removed', { sourceId: id, versions: outcome.versionIds.length, error: (error as Error).message });
        }
        deps.afterDeletion();
        const next = outcome.parentId ? `/admin/sources/${outcome.parentId}` : '/admin/sources';
        return respond(post, success('source_deleted', 200, { deleted: id, scope: outcome.scope, documents: outcome.documents, versions: outcome.versionIds.length, indexJobId: outcome.jobId }, { next }));
      }
    }
  });
}

type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

interface LockedRegistry {
  id: string;
  name: string;
  kind: SourceKind;
  location: string;
  version: number;
}

const lockRegistry = async (tx: Tx, id: string): Promise<LockedRegistry | null> =>
  (await tx.$queryRaw<LockedRegistry[]>`select id, name, kind, location, version from "Source" where id = ${id}::uuid for update`)[0] ?? null;

const SERVED: readonly DocumentStatus[] = ['active', 'missing'];
const VECTOR_TABLE = /^[a-z0-9_]+$/u;

export function prismaSourceDeletionStore(db: Db): SourceDeletionStore {
  return {
    deleteSource(id, expectedVersion, actorId) {
      return db.$transaction(
        async (tx): Promise<DeleteSourceOutcome> => {
          // What the id names, locked against a concurrent edit or fetch request
          const [document] = await tx.$queryRaw<{ id: string; sourceId: string; title: string; version: number }[]>`select id, "sourceId", title, version from "Document" where id = ${id}::uuid for update`;
          const registry = await lockRegistry(tx, document ? document.sourceId : id);
          if (!registry) return { kind: 'not_found' };
          if (isFrozenSource(registry)) return { kind: 'protected' };
          const version = document ? document.version : registry.version;
          if (version !== expectedVersion) return { kind: 'stale', version };
          const scope: 'registry' | 'document' = document && registry.kind === 'listing' ? 'document' : 'registry';
          const documentIds = scope === 'document' ? [document!.id] : (await tx.document.findMany({ where: { sourceId: registry.id }, select: { id: true } })).map(row => row.id);

          // A document of the frozen snapshot that names one of these as its other-language version
          // would be changed by the deletion: the evaluation's rows stay as they are
          const frozenPartner = await tx.document.count({ where: { languageVersionId: { in: documentIds }, source: { kind: 'upload', location: { startsWith: SNAPSHOT_LOCATION_PREFIX } } } });
          if (frozenPartner > 0) return { kind: 'protected' };

          // A running job would write into rows that are about to go; a queued one goes with them
          const running = await tx.ingestionJob.findFirst({
            where: { status: 'running', OR: [{ sourceId: registry.id, ...(scope === 'document' && { documentId: null }) }, { documentId: { in: documentIds } }] },
            select: { id: true }
          });
          if (running) return { kind: 'job_running', jobId: running.id };

          const documents = await tx.document.findMany({ where: { id: { in: documentIds } }, select: { status: true, currentVersionId: true, title: true } });
          const served = documents.some(row => SERVED.includes(row.status) && row.currentVersionId !== null);
          const versionIds = (await tx.documentVersion.findMany({ where: { documentId: { in: documentIds } }, select: { id: true } })).map(row => row.id);

          // The vectors of their chunks, in every vector table that exists
          if (versionIds.length > 0) {
            const configurations = await tx.embeddingConfiguration.findMany({ select: { name: true } });
            for (const { name } of configurations) {
              if (!VECTOR_TABLE.test(name)) continue;
              const table = vectorTableName(name);
              const [exists] = await tx.$queryRaw<{ found: string | null }[]>`select to_regclass(${`public."${table}"`}::text)::text as found`;
              if (!exists?.found) continue;
              await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "chunk_id" IN (SELECT "id" FROM "Chunk" WHERE "documentVersionId" = ANY($1::uuid[]))`, versionIds);
            }
          }

          // The documents with their versions, chunks, transcriptions, guides, tags and jobs (cascades)
          await tx.document.updateMany({ where: { id: { in: documentIds } }, data: { currentVersionId: null } });
          await tx.document.deleteMany({ where: { id: { in: documentIds } } });
          // The registry entry with its tags, its jobs and its own history (cascades)
          if (scope === 'registry') await tx.source.delete({ where: { id: registry.id } });

          // The BM25 file holds the served chunks: an index job of the whole corpus rebuilds it without them
          let jobId: string | null = null;
          if (served) {
            const queued = await tx.ingestionJob.findFirst({ where: { stage: 'index', status: 'queued', sourceId: null, documentId: null }, select: { id: true } });
            const active = await tx.activeConfiguration.findUnique({ where: { id: 1 }, select: { chunkConfigurationId: true, embeddingConfigurationId: true } });
            if (queued) jobId = queued.id;
            else if (active) {
              const job = await tx.ingestionJob.create({
                data: { stage: 'index', status: 'queued', trigger: 'administrator', sourceId: null, documentId: null, requestedById: actorId, ...active },
                select: { id: true }
              });
              jobId = job.id;
            }
          }

          const address = /^https?:\/\//iu.test(registry.location) ? registry.location : null;
          if (scope === 'registry') {
            // Without a source id, so that the event outlives the registry entry it names
            await tx.registryEvent.create({
              data: { subject: 'source', subjectId: registry.id, sourceId: null, actor: actorId, action: 'deleted', detail: { name: registry.name, kind: registry.kind, location: address, documents: documentIds.length, versions: versionIds.length, jobId } }
            });
          } else {
            await tx.registryEvent.create({
              data: { subject: 'document', subjectId: document!.id, sourceId: registry.id, actor: actorId, action: 'deleted', detail: { title: document!.title, documents: 1, versions: versionIds.length, jobId } }
            });
          }
          return { kind: 'deleted', scope, documents: documentIds.length, versionIds, jobId, parentId: scope === 'document' ? registry.id : null };
        },
        { timeout: 60_000 }
      );
    }
  };
}

