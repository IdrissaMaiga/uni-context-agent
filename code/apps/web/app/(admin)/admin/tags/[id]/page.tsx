import { AdminEventList } from '../../../../../components/admin-events.tsx';
import { AdminTagForm, TagFacts } from '../../../../../components/admin-tags.tsx';
import { ActionForm, AdminEmpty, AdminHead, AdminOutcome } from '../../../../../components/admin-ui.tsx';
import { Id } from '../../../../../lib/admin/request.ts';
import type { EventSummary, TagSummary } from '../../../../../lib/admin/store.ts';
import { serverI18n } from '../../../../../lib/i18n/server.ts';
import { adminContext, first, type Search } from '../../data.ts';

// One tag (architecture.md, Sections 3.1 and 4.1): its edit form, the jobs for what carries it, its
// deletion while nothing carries it, and its history with its attachments

export const dynamic = 'force-dynamic';

export default async function AdminTagPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const { id } = await params;
  const query = await searchParams;
  const { store, csrf } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  let tag: TagSummary | null = null;
  let events: EventSummary[] = [];
  let failed = false;
  if (Id.safeParse(id).success) {
    try {
      [tag, { items: events }] = await Promise.all([store.getTag(id), store.listEvents({ tagId: id }, { page: 1, pageSize: 10 })]);
    } catch {
      failed = true;
    }
  }
  if (failed) return <p className="alert alert-error">{ta.common.dbError}</p>;
  if (!tag) {
    return (
      <AdminEmpty title={ta.tags.noTag}>
        <a href="/admin/tags">{ta.tags.backToTags}</a>
      </AdminEmpty>
    );
  }
  const next = `/admin/tags/${tag.id}`;
  const carried = tag.sources + tag.documents > 0;
  return (
    <>
      <AdminHead
        title={tag.labelEn}
        lead={`${tag.labelHu} · ${tag.slug}`}
        actions={
          <>
            {tag.sources > 0 && <ActionForm action="/api/admin/jobs" csrf={csrf} next={next} label={ta.tags.fetchTaggedSources} tone="primary" fields={{ stage: 'fetch', tag: tag.slug }} confirm={ta.tags.fetchTaggedConfirm(tag.slug)} />}
            {tag.sources > 0 && <ActionForm action="/api/admin/jobs" csrf={csrf} next={next} label={ta.tags.reindexTaggedSources} fields={{ stage: 'index', tag: tag.slug }} confirm={ta.tags.reindexTaggedConfirm(tag.slug)} />}
            {!carried && (
              <ActionForm action={`/api/admin/tags/${tag.id}/delete`} csrf={csrf} next={next} label={ta.common.delete} tone="danger" fields={{ version: String(tag.version) }} confirm={ta.tags.deleteTagConfirm(tag.slug)} />
            )}
          </>
        }
      />
      <AdminOutcome notice={first(query.notice)} error={first(query.error)} notices={ta.notices} errors={ta.errors} />
      <TagFacts tag={tag} ta={ta} />
      <div className="admin-split">
        <section className="card admin-card admin-form-card">
          <header className="admin-card-head">
            <h2>{ta.tags.title}</h2>
          </header>
          <AdminTagForm tag={tag} csrf={csrf} ta={ta} />
          {carried && <p className="field-hint">{ta.tags.tagInUse} <a href={`/admin/sources?tag=${tag.slug}`}>{ta.tags.sourcesWithIt}</a>.</p>}
        </section>
        <section className="card admin-card">
          <header className="admin-card-head">
            <h2>{ta.history.title}</h2>
            <a className="admin-more" href={`/admin/history?tagId=${tag.id}`}>
              {ta.sourceDetail.fullHistory}
            </a>
          </header>
          <AdminEventList events={events} ta={ta} />
        </section>
      </div>
    </>
  );
}
