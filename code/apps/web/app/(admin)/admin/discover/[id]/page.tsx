import { CandidateFilters, CandidatesTable, DiscoveryOutcome, DiscoveryRunFacts } from '../../../../../components/admin-discovery.tsx';
import { AdminHead } from '../../../../../components/admin-ui.tsx';
import { CandidatesQuery } from '../../../../../lib/admin/discovery-handlers.ts';
import { prismaDiscoveryStore } from '../../../../../lib/admin/discovery-store.ts';
import { pathWith } from '../../../../../lib/admin/format.ts';
import { Id } from '../../../../../lib/admin/request.ts';
import { db } from '../../../../../lib/db.ts';
import { serverI18n } from '../../../../../lib/i18n/server.ts';
import { adminContext, first, queryOf, type Search } from '../../data.ts';
import { notFound } from 'next/navigation';

// One discovery run (architecture.md, Section 5.1, "Discovery"): its facts and its candidates, best
// first, filtered by type and status, with Accept, Reject and "Accept selected"

export const dynamic = 'force-dynamic';

export default async function AdminDiscoveryRunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const { id } = await params;
  if (!Id.safeParse(id).success) notFound();
  const query = await searchParams;
  const { store, csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  const discovery = prismaDiscoveryStore(db());
  const parsed = CandidatesQuery.safeParse(queryOf(query, ['type', 'status', 'sort']));
  const filter = parsed.success ? parsed.data : {};
  const run = await discovery.getRun(id);
  if (!run) notFound();
  const [candidates, tags] = await Promise.all([discovery.listCandidates(id, filter), store.listTags()]);
  const next = pathWith(`/admin/discover/${id}`, { type: filter.type, status: filter.status, sort: filter.sort });
  return (
    <>
      <AdminHead
        title={ta.discovery.runTitle(run.topic)}
        lead={ta.discovery.runLead}
        actions={
          <a className="button" href="/admin/discover">
            {ta.discovery.allRuns}
          </a>
        }
      />
      <DiscoveryOutcome notice={first(query.notice)} error={first(query.error)} ta={ta} />
      <section className="card admin-card">
        <DiscoveryRunFacts run={run} ta={ta} />
      </section>
      <CandidateFilters runId={id} type={filter.type} status={filter.status} sort={filter.sort} ta={ta} />
      <section className="card admin-card">
        <CandidatesTable run={run} candidates={candidates} tags={tags} csrf={csrf} next={next} ta={ta} />
      </section>
    </>
  );
}
