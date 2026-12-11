import { notFound } from 'next/navigation';
import { AcceptCandidateForm, DiscoveryOutcome } from '../../../../../../../components/admin-discovery.tsx';
import { AdminHead } from '../../../../../../../components/admin-ui.tsx';
import { prismaDiscoveryStore } from '../../../../../../../lib/admin/discovery-store.ts';
import { Id } from '../../../../../../../lib/admin/request.ts';
import { db } from '../../../../../../../lib/db.ts';
import { serverI18n } from '../../../../../../../lib/i18n/server.ts';
import { adminContext, first, type Search } from '../../../../data.ts';

// Accepting one discovery candidate (architecture.md, Section 5.1, "Discovery"): its name, its kind
// (a web page, a file or a website), its category, programmes and tags, then the source is created
// as "Add source by link" creates one and its fetch is queued

export const dynamic = 'force-dynamic';

export default async function AdminAcceptCandidatePage({ params, searchParams }: { params: Promise<{ id: string; candidateId: string }>; searchParams: Search }) {
  const { id, candidateId } = await params;
  if (!Id.safeParse(id).success || !Id.safeParse(candidateId).success) notFound();
  const query = await searchParams;
  const { store, csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  const discovery = prismaDiscoveryStore(db());
  const [run, candidates, tags] = await Promise.all([discovery.getRun(id), discovery.getCandidates(id, [candidateId]), store.listTags()]);
  const candidate = candidates[0];
  if (!run || !candidate) notFound();
  return (
    <>
      <AdminHead title={ta.discovery.acceptTitle} lead={ta.discovery.acceptLead(run.topic)} />
      <DiscoveryOutcome notice={first(query.notice)} error={first(query.error)} ta={ta} />
      <section className="card admin-card admin-form-card">
        <AcceptCandidateForm run={run} candidate={candidate} tags={tags} csrf={csrf} ta={ta} />
      </section>
    </>
  );
}
