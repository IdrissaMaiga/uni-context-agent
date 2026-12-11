import type { ReactNode } from 'react';
import { AdminConfiguration } from '../../../components/admin-configuration.tsx';
import { AdminEventList } from '../../../components/admin-events.tsx';
import { AdminJobList } from '../../../components/admin-jobs.tsx';
import { ActionForm, AdminHead, AdminOutcome } from '../../../components/admin-ui.tsx';
import { ActivityIcon, AlertIcon, FileIcon, HistoryIcon, LayersIcon, SettingsIcon } from '../../../components/icons.tsx';
import { loadOverview, type AdminOverview } from '../../../lib/admin/page-data.ts';
import { loadedBm25Generation } from '../../../lib/chat/retrieval.ts';
import { serverI18n } from '../../../lib/i18n/server.ts';
import { adminContext, first, type Search } from './data.ts';

// The overview of the admin area (architecture.md, Section 3.1): the figures, the main actions, the
// active configuration, and the latest five jobs and changes with links to their full views

export const dynamic = 'force-dynamic';

function Stat({ label, value, tone, icon, href }: { label: string; value: number; tone: string; icon: ReactNode; href: string }) {
  return (
    <a className={`stat stat-${tone}`} href={href}>
      <span className="stat-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </a>
  );
}

function Card({ title, icon, more, children }: { title: string; icon: ReactNode; more?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section className="card admin-card">
      <header className="admin-card-head">
        <span className="card-icon" aria-hidden="true">
          {icon}
        </span>
        <h2>{title}</h2>
        {more && (
          <a className="admin-more" href={more.href}>
            {more.label}
          </a>
        )}
      </header>
      {children}
    </section>
  );
}

export default async function AdminOverviewPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const { store, csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  let data: AdminOverview | null = null;
  try {
    data = await loadOverview(store);
  } catch {
    // No error text reaches the page: it may hold the connection string
    data = null;
  }
  // Only a source with an address of its own is fetched: an uploaded file and a pasted text are not
  const fetchable = data?.sources.filter(source => source.enabled && source.kind !== 'upload' && source.kind !== 'text').length ?? 0;

  return (
    <>
      <AdminHead
        title={ta.overview.title}
        lead={ta.overview.lead}
        actions={
          <>
            <a className="button button-primary" href="/admin/sources/new">
              {ta.overview.addSource}
            </a>
            {fetchable > 0 && (
              <ActionForm
                action="/api/admin/jobs"
                csrf={csrf}
                next="/admin"
                label={ta.overview.fetchAllEnabled(fetchable)}
                fields={{ stage: 'fetch' }}
                confirm={ta.overview.fetchAllConfirm(fetchable)}
              />
            )}
          </>
        }
      />
      <AdminOutcome notice={first(params.notice)} error={first(params.error)} notices={ta.notices} errors={ta.errors} />
      {!data ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : (
        <>
          <div className="stats">
            <Stat label={ta.overview.statSources} value={data.figures.sources} tone="info" icon={<LayersIcon />} href="/admin/sources" />
            <Stat label={ta.overview.statServed} value={data.figures.activeDocuments} tone="success" icon={<FileIcon />} href="/admin/sources?state=active" />
            <Stat label={ta.overview.statReview} value={data.figures.pendingReview} tone="warning" icon={<HistoryIcon />} href="/admin/sources?state=pending_review" />
            <Stat label={ta.overview.statMissing} value={data.figures.missingDocuments} tone="danger" icon={<AlertIcon />} href="/admin/sources?state=missing" />
            <Stat label={ta.overview.statOpenJobs} value={data.figures.openJobs} tone="accent" icon={<ActivityIcon />} href="/admin/jobs" />
            <Stat label={ta.overview.statFailedJobs} value={data.figures.failedJobs} tone="danger" icon={<AlertIcon />} href="/admin/jobs?status=failed" />
          </div>
          {data.figures.failingSources > 0 && (
            <p className="alert alert-error" role="status">
              <AlertIcon />
              <span>
                {data.figures.failingSources === 1 ? ta.overview.failingOne : ta.overview.failingMany(data.figures.failingSources)}{' '}
                <a href="/admin/sources?state=failing">{ta.overview.failingLink}</a>
              </span>
            </p>
          )}
          {data.figures.missingDocuments > 0 && (
            <p className="alert alert-error" role="status">
              <AlertIcon />
              <span>
                {data.figures.missingDocuments === 1 ? ta.overview.missingOne : ta.overview.missingMany(data.figures.missingDocuments)}{' '}
                <a href="/admin/sources?state=missing">{ta.overview.missingLink}</a>
              </span>
            </p>
          )}
          {data.figures.pendingReview > 0 && (
            <p className="alert alert-info" role="status">
              <HistoryIcon />
              <span>
                {data.figures.pendingReview === 1 ? ta.overview.reviewOne : ta.overview.reviewMany(data.figures.pendingReview)}{' '}
                <a href="/admin/sources?state=pending_review">{ta.overview.reviewLink}</a>
              </span>
            </p>
          )}
          {fetchable === 0 && (
            <p className="alert alert-info" role="status">
              <LayersIcon />
              <span>
                {ta.overview.noFetchable}{' '}
                <a href="/admin/sources?add=link">{ta.overview.noFetchableLink}</a> {ta.overview.noFetchableSuffix}
              </span>
            </p>
          )}
          <div className="admin-grid">
            <Card title={ta.overview.latestJobs} icon={<ActivityIcon />} more={{ href: '/admin/jobs', label: ta.overview.allJobs }}>
              <AdminJobList jobs={data.jobs} ta={ta} />
            </Card>
            <Card title={ta.overview.latestChanges} icon={<HistoryIcon />} more={{ href: '/admin/history', label: ta.overview.fullHistory }}>
              <AdminEventList events={data.events} ta={ta} />
            </Card>
          </div>
          <Card title={ta.overview.activeConfig} icon={<SettingsIcon />}>
            <AdminConfiguration configuration={data.configuration} loadedGeneration={loadedBm25Generation()} ta={ta} />
            <div className="admin-card-actions">
              <ActionForm
                action="/api/admin/jobs"
                csrf={csrf}
                next="/admin"
                label={ta.overview.rebuildIndex}
                fields={{ stage: 'index' }}
                confirm={ta.overview.rebuildIndexConfirm}
              />
              <span className="field-hint">{ta.overview.rechunkHint}</span>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
