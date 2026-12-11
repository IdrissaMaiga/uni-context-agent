import { DiscoveryOutcome, DiscoveryRunForm, DiscoveryRunsTable } from '../../../../components/admin-discovery.tsx';
import { AdminHead, AdminPager } from '../../../../components/admin-ui.tsx';
import { prismaDiscoveryStore, type DiscoveryRunSummary } from '../../../../lib/admin/discovery-store.ts';
import { PAGE_SIZE } from '../../../../lib/admin/request.ts';
import type { Page } from '../../../../lib/admin/store.ts';
import { db } from '../../../../lib/db.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';
import { adminContext, first, type Search } from '../data.ts';

// Discover sources (architecture.md, Sections 3.1 and 5.1, "Discovery"): a topic starts a run that
// the worker carries out on the university's own sites; the runs are listed newest first

export const dynamic = 'force-dynamic';

export default async function AdminDiscoverPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const { csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  const page = Math.max(1, Number(first(params.page)) || 1);
  let runs: Page<DiscoveryRunSummary> | null = null;
  try {
    runs = await prismaDiscoveryStore(db()).listRuns({ page, pageSize: PAGE_SIZE });
  } catch {
    runs = null;
  }
  const busy = runs?.items.some(run => run.status === 'queued' || run.status === 'running') ?? false;
  return (
    <>
      <AdminHead
        title={ta.discovery.title}
        lead={ta.discovery.lead}
        actions={
          <a className="button" href="/admin/sources">
            {ta.discovery.backToSources}
          </a>
        }
      />
      <DiscoveryOutcome notice={first(params.notice)} error={first(params.error)} ta={ta} />
      <section className="card admin-card admin-form-card">
        <header className="admin-card-head">
          <h2>{ta.discovery.newRun}</h2>
        </header>
        <DiscoveryRunForm csrf={csrf} busy={busy} ta={ta} />
      </section>
      {!runs ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : (
        <section className="card admin-card">
          <header className="admin-card-head">
            <h2>{ta.discovery.runs}</h2>
          </header>
          <DiscoveryRunsTable runs={runs.items} ta={ta} />
          <AdminPager path="/admin/discover" query={{}} page={runs.page} pageSize={runs.pageSize} total={runs.total} tc={ta.components} />
        </section>
      )}
    </>
  );
}
