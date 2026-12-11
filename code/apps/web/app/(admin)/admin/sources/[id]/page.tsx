import { redirect } from 'next/navigation';
import { AdminDocumentForm } from '../../../../../components/admin-document-form.tsx';
import { DocumentActions } from '../../../../../components/admin-documents.tsx';
import { AdminEventList } from '../../../../../components/admin-events.tsx';
import { AdminJobList } from '../../../../../components/admin-jobs.tsx';
import { AdminSourceGuide, AdminVersions, AdminVisibility, type VersionRow } from '../../../../../components/admin-source-detail.tsx';
import { AdminSourceForm } from '../../../../../components/admin-source-form.tsx';
import { AdminSourceList, ReadOnlyLock, SourceStateBadges, sourceOrigin } from '../../../../../components/admin-source-list.tsx';
import { SourceActions, SourceDeleteAction } from '../../../../../components/admin-sources.tsx';
import { AdminTagPicker, TagChips } from '../../../../../components/admin-tags.tsx';
import { AdminUploadVersionForm } from '../../../../../components/admin-upload.tsx';
import { AdminEmpty, AdminHead, AdminOutcome } from '../../../../../components/admin-ui.tsx';
import { statusLabel } from '../../../../../components/badge.tsx';
import { SourceTypeIcon } from '../../../../../components/source-type-icon.tsx';
import { Id } from '../../../../../lib/admin/request.ts';
import type { DocumentSummary, EventSummary, JobSummary, SourceSummary, TagSummary } from '../../../../../lib/admin/store.ts';
import { db } from '../../../../../lib/db.ts';
import { serverI18n } from '../../../../../lib/i18n/server.ts';
import { loadSourceEntry, loadWebsiteChildren, type SourceEntry } from '../../../../../lib/sources/catalogue.ts';
import { adminContext, first, type Search } from '../../data.ts';

// One source (architecture.md, Sections 3.1, 4.1 and 5.1): its guide, its metadata with the field
// locks, its versions, its tags, its jobs and history, and the actions. A page, file, uploaded file
// or pasted text is one source, whatever registry entry brought it in; a website shows its own
// settings and the sources it discovered. A source the evaluation uses is shown read-only, with a lock.

export const dynamic = 'force-dynamic';

const LISTED = 6;

interface Loaded {
  entry: SourceEntry;
  document: DocumentSummary | null;
  registry: SourceSummary | null;
  versions: VersionRow[];
  currentVersionId: string | null;
  children: SourceEntry[];
  jobs: JobSummary[];
  events: EventSummary[];
  library: TagSummary[];
}

async function load(id: string): Promise<Loaded | null> {
  const { store } = await adminContext();
  const entry = await loadSourceEntry(db(), id);
  if (!entry) return null;
  const single = entry.entity === 'document' && entry.parentId === null;
  const [document, registry, versionRows, children, jobs, events, library] = await Promise.all([
    entry.documentId ? store.getDocument(entry.documentId) : Promise.resolve(null),
    entry.entity !== 'document' || single ? store.getSource(entry.registryId) : Promise.resolve(null),
    entry.documentId
      ? db().documentVersion.findMany({
          where: { documentId: entry.documentId },
          orderBy: { version: 'desc' },
          select: { id: true, version: true, contentHash: true, mimeType: true, pageCount: true, ocrPages: true, parseStatus: true, fetchedAt: true, supersededAt: true, uploadedById: true }
        })
      : Promise.resolve([]),
    entry.entity === 'website' ? loadWebsiteChildren(db(), entry.registryId) : Promise.resolve([]),
    store.listJobs(entry.documentId && !single ? { documentId: entry.documentId } : { sourceId: entry.registryId }, { page: 1, pageSize: LISTED }),
    store.listEvents(entry.documentId && !single ? { subject: 'document', subjectId: entry.documentId } : { sourceId: entry.registryId }, { page: 1, pageSize: LISTED }),
    store.listTags()
  ]);
  const currentVersionId = entry.documentId ? ((await db().document.findUnique({ where: { id: entry.documentId }, select: { currentVersionId: true } }))?.currentVersionId ?? null) : null;
  const versions = versionRows.map(({ uploadedById, ...version }) => ({ ...version, uploaded: uploadedById !== null }));
  return { entry, document, registry, versions, currentVersionId, children, jobs: jobs.items, events: events.items, library };
}

export default async function AdminSourcePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const { id } = await params;
  const query = await searchParams;
  const { csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  let loaded: Loaded | null = null;
  let failed = false;
  if (Id.safeParse(id).success) {
    try {
      loaded = await load(id);
    } catch {
      failed = true;
    }
  }
  if (failed) return <p className="alert alert-error">{ta.common.dbError}</p>;
  if (!loaded) {
    return (
      <AdminEmpty title={ta.sourceDetail.noSource}>
        <a href="/admin/sources">{ta.sourceDetail.backToSources}</a>
      </AdminEmpty>
    );
  }
  // A registry entry of one page or file opens as its source, under one address
  if (loaded.entry.id !== id) redirect(`/admin/sources/${loaded.entry.id}${query.notice ? `?notice=${encodeURIComponent(String(first(query.notice)))}` : ''}`);
  const { entry, document, registry, versions, currentVersionId, children, jobs, events, library } = loaded;
  const next = `/admin/sources/${entry.id}`;
  const historyLink = entry.documentId && entry.parentId !== null ? `/admin/history?subject=document&subjectId=${entry.documentId}` : `/admin/history?sourceId=${entry.registryId}`;
  const parent = entry.parentId ? await db().source.findUnique({ where: { id: entry.parentId }, select: { id: true, name: true } }) : null;
  const editableRegistry = registry && !registry.frozen && ['page', 'file', 'listing'].includes(registry.kind);
  const origin = sourceOrigin(entry, ta);

  return (
    <>
      <nav className="source-breadcrumb" aria-label={ta.sourceDetail.breadcrumbLabel}>
        <a href="/admin/sources">{ta.sourceDetail.breadcrumbSources}</a>
        {parent && (
          <>
            <span aria-hidden="true">/</span>
            <a href={`/admin/sources/${parent.id}`}>{parent.name}</a>
          </>
        )}
      </nav>
      <AdminHead
        title={entry.title}
        lead={`${ta.sources.typeLabels[entry.type] ?? entry.type}${origin ? ` · ${origin}` : ''}${entry.parentTitle ? ` · ${ta.sourceDetail.foundOn(entry.parentTitle)}` : ''}`}
        actions={
          <>
            {document && !document.frozen && <DocumentActions document={document} csrf={csrf} next={next} edit={false} ta={ta} />}
            {registry && !registry.frozen && <SourceActions source={registry} csrf={csrf} next={next} detail ta={ta} />}
            <SourceDeleteAction entry={entry} csrf={csrf} next={next} ta={ta} />
          </>
        }
      />
      <AdminOutcome notice={first(query.notice)} error={first(query.error)} notices={ta.notices} errors={ta.errors} />
      <div className="admin-facts-row">
        <SourceTypeIcon type={entry.type} size={20} />
        {entry.frozen && <ReadOnlyLock size={16} ta={ta} />}
        <SourceStateBadges entry={entry} ta={ta} />
        {document?.version && (
          <span>
            {ta.sourceDetail.versionInfo(document.version.number)}
            {document.version.pageCount !== null && `, ${ta.sourceDetail.pageCount(document.version.pageCount)}`}
          </span>
        )}
        {document && Object.keys(document.chunks).length > 0 && (
          <span>
            {Object.entries(document.chunks)
              .map(([name, count]) => ta.sourceDetail.chunks(count, name))
              .join(', ')}
          </span>
        )}
        {entry.url && (
          <a href={entry.url} rel="noreferrer" className="cell-clip" title={entry.url}>
            {ta.sourceDetail.openOriginal}
          </a>
        )}
        {entry.tags.length > 0 && <TagChips tags={entry.tags} ta={ta} />}
      </div>
      {document?.newestVersion && (
        <p className={`alert ${document.newestVersion.parseStatus === 'failed' ? 'alert-error' : 'alert-info'}`} role="status">
          <span>
            {ta.sourceDetail.versionInfo(document.newestVersion.number)}{' '}
            {document.newestVersion.parseStatus === 'failed'
              ? ta.sourceDetail.newestParseFailed(document.newestVersion.warnings.join('; '))
              : document.newestVersion.parseStatus === 'pending'
                ? ta.sourceDetail.newestPending
                : document.status === 'pending_review'
                  ? ta.sourceDetail.newestParsedReview
                  : ta.sourceDetail.newestParsedNotServed}
          </span>
        </p>
      )}
      {entry.entity === 'waiting' && (
        <p className="alert alert-info" role="status">
          <span>{entry.enabled ? ta.sourceDetail.waitingEnabled : ta.sourceDetail.waitingDisabled}</span>
        </p>
      )}

      {entry.entity === 'document' && <AdminSourceGuide guide={entry.guide} entry={entry} ta={ta} />}

      {entry.entity === 'website' && (
        <section className="source-children" aria-label={ta.sourceDetail.theSources}>
          <h2 className="source-section-title">{ta.sourceDetail.itsSources(children.length)}</h2>
          {children.length > 0 ? (
            <AdminSourceList entries={children} caption={ta.sourceDetail.theSources} ta={ta} actions={{ csrf, next }} />
          ) : (
            <AdminEmpty title={ta.sourceDetail.noChildDiscovered}>{ta.sourceDetail.fetchWebsite}</AdminEmpty>
          )}
        </section>
      )}

      <div className="admin-split">
        <section className="card admin-card admin-form-card">
          {document && (
            <>
              <header className="admin-card-head">
                <h2>{ta.sourceDetail.metadata}</h2>
              </header>
              {document.frozen ? (
                <dl className="admin-facts">
                  <dt>{ta.sourceDetail.category}</dt>
                  <dd>{ta.components.categories[document.documentType] ?? statusLabel(document.documentType)}</dd>
                  <dt>{ta.sourceDetail.language}</dt>
                  <dd>{ta.sourceDetail.languageNames[document.language] ?? document.language}</dd>
                  <dt>{ta.sourceDetail.programmes}</dt>
                  <dd>{document.programmes.join(', ') || ta.sourceDetail.everyProgramme}</dd>
                  <dt>{ta.sourceDetail.valid}</dt>
                  <dd>{ta.sourceDetail.validRange(document.validFrom ?? ta.sourceDetail.validOpen, document.validTo ?? ta.sourceDetail.validOpen)}</dd>
                </dl>
              ) : (
                <AdminDocumentForm document={document} csrf={csrf} ta={ta} />
              )}
            </>
          )}
          {document && !document.frozen && (
            <>
              <header className="admin-card-head">
                <h2>{ta.sourceDetail.publicApi}</h2>
              </header>
              <AdminVisibility entry={entry} version={document.metadataVersion} csrf={csrf} next={next} ta={ta} />
              <header className="admin-card-head">
                <h2>{ta.sourceDetail.tags}</h2>
              </header>
              <AdminTagPicker action={`/api/admin/documents/${document.id}/tags`} csrf={csrf} next={next} version={document.metadataVersion} library={library} selected={document.tags.own} inherited={document.tags.inherited} ta={ta} />
            </>
          )}
          {editableRegistry && registry && (
            <>
              <header className="admin-card-head">
                <h2>{entry.entity === 'website' ? ta.sourceDetail.websiteSettings : ta.sourceDetail.fetchSettings}</h2>
              </header>
              <AdminSourceForm source={registry} csrf={csrf} next={next} ta={ta} />
              {entry.entity !== 'document' && (
                <>
                  <header className="admin-card-head">
                    <h2>{ta.sourceDetail.tags}</h2>
                  </header>
                  <p className="field-hint">{ta.sourceDetail.websiteTagsHint}</p>
                  <AdminTagPicker action={`/api/admin/sources/${registry.id}/tags`} csrf={csrf} next={next} version={registry.version} library={library} selected={registry.tags} ta={ta} />
                </>
              )}
            </>
          )}
          {document && !document.frozen && (
            <>
              <header className="admin-card-head">
                <h2>{ta.sourceDetail.uploadNewVersion}</h2>
              </header>
              <AdminUploadVersionForm documentId={document.id} csrf={csrf} next={next} ta={ta} />
            </>
          )}
        </section>
        <div className="source-side">
          {entry.entity === 'document' && (
            <section className="card admin-card">
              <header className="admin-card-head">
                <h2>{ta.sourceDetail.versions}</h2>
              </header>
              <AdminVersions versions={versions} currentVersionId={currentVersionId} ta={ta} />
            </section>
          )}
          <section className="card admin-card">
            <header className="admin-card-head">
              <h2>{ta.sourceDetail.jobs}</h2>
              <a className="admin-more" href="/admin/jobs">
                {ta.sourceDetail.allJobs}
              </a>
            </header>
            {jobs.length > 0 ? <AdminJobList jobs={jobs} ta={ta} /> : <p className="note">{ta.sourceDetail.noJob}</p>}
          </section>
          <section className="card admin-card">
            <header className="admin-card-head">
              <h2>{ta.sourceDetail.history}</h2>
              <a className="admin-more" href={historyLink}>
                {ta.sourceDetail.fullHistory}
              </a>
            </header>
            <AdminEventList events={events} ta={ta} />
          </section>
        </div>
      </div>
    </>
  );
}
