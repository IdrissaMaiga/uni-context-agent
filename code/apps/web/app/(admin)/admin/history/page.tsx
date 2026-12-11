import { AdminEventsTable } from '../../../../components/admin-events.tsx';
import { AdminEmpty, AdminHead, AdminOutcome, AdminPager } from '../../../../components/admin-ui.tsx';
import { EventsQuery, PAGE_SIZE } from '../../../../lib/admin/request.ts';
import { REGISTRY_ACTIONS, REGISTRY_SUBJECTS, type EventFilter, type EventSummary, type Page, type SourceSummary } from '../../../../lib/admin/store.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';
import { adminContext, first, queryOf, type Search } from '../data.ts';

// The change history of the registry (architecture.md, Sections 3.1 and 4.3), filtered per subject,
// per source (with the events of its documents), per document or tag (by its id, reached from its
// page) and per action, 25 to a page

export const dynamic = 'force-dynamic';

const KEYS = ['subject', 'subjectId', 'sourceId', 'action', 'tagId', 'page'] as const;

export default async function AdminHistoryPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const { store } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  const parsed = EventsQuery.safeParse(queryOf(params, KEYS));
  const page = parsed.success ? parsed.data.page : 1;
  const filter: EventFilter = parsed.success ? { subject: parsed.data.subject, subjectId: parsed.data.subjectId, sourceId: parsed.data.sourceId, action: parsed.data.action, tagId: parsed.data.tagId } : {};
  let events: Page<EventSummary> | null = null;
  let sources: SourceSummary[] = [];
  let subjectName: string | null = null;
  try {
    [events, sources] = await Promise.all([store.listEvents(filter, { page, pageSize: PAGE_SIZE }), store.listSources()]);
    if (filter.tagId) subjectName = (await store.getTag(filter.tagId))?.slug ?? null;
    if (filter.subjectId) {
      subjectName = filter.subject === 'document' ? ((await store.getDocument(filter.subjectId))?.title ?? null) : (sources.find(source => source.id === filter.subjectId)?.name ?? null);
    }
  } catch {
    events = null;
  }
  const query = parsed.success ? queryOf(params, KEYS.filter(key => key !== 'page')) : {};
  const filtered = Object.values(query).some(Boolean);
  return (
    <>
      <AdminHead title={ta.history.title} lead={ta.history.lead} />
      <AdminOutcome notice={first(params.notice)} error={first(params.error)} notices={ta.notices} errors={ta.errors} />
      {!parsed.success && <p className="alert alert-error">{ta.history.invalidFilter}</p>}
      <form method="get" action="/admin/history" className="admin-filter">
        <label className="field">
          <span className="field-label">{ta.history.subject}</span>
          <select name="subject" defaultValue={query.subject ?? ''}>
            <option value="">{ta.common.any}</option>
            {REGISTRY_SUBJECTS.map(value => (
              <option key={value} value={value}>
                {ta.history.subjectLabels[value] ?? value}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{ta.history.source}</span>
          <select name="sourceId" defaultValue={query.sourceId ?? ''}>
            <option value="">{ta.common.any}</option>
            {sources.map(source => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{ta.history.action}</span>
          <select name="action" defaultValue={query.action ?? ''}>
            <option value="">{ta.common.any}</option>
            {REGISTRY_ACTIONS.map(value => (
              <option key={value} value={value}>
                {ta.history.actionLabels[value] ?? value}
              </option>
            ))}
          </select>
        </label>
        {query.subjectId && <input type="hidden" name="subjectId" value={query.subjectId} />}
        {query.tagId && <input type="hidden" name="tagId" value={query.tagId} />}
        <button type="submit" className="button">
          {ta.common.filter}
        </button>
        {filtered && (
          <a className="button button-quiet" href="/admin/history">
            {ta.common.clear}
          </a>
        )}
      </form>
      {query.tagId && !query.subjectId && (
        <p className="alert alert-info">
          <span>
            {ta.history.tagChanges(subjectName ?? query.tagId)} <a href="/admin/history">{ta.history.showEveryChange}</a>
          </span>
        </p>
      )}
      {query.subjectId && (
        <p className="alert alert-info">
          <span>
            {ta.history.itemChanges(query.subject ? (ta.history.subjectLabels[query.subject] ?? query.subject) : 'item', subjectName ?? query.subjectId)} <a href="/admin/history">{ta.history.showEveryChange}</a>
          </span>
        </p>
      )}
      {!events ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : events.items.length === 0 ? (
        <AdminEmpty title={filtered ? ta.history.noChangeMatch : ta.history.noChangeYet}>
          {filtered ? <a href="/admin/history">{ta.history.showEveryChange}</a> : ta.history.noChangeHint}
        </AdminEmpty>
      ) : (
        <section className="card admin-card">
          <AdminEventsTable events={events.items} ta={ta} />
          <AdminPager path="/admin/history" query={query} page={events.page} pageSize={events.pageSize} total={events.total} tc={ta.components} />
        </section>
      )}
    </>
  );
}
