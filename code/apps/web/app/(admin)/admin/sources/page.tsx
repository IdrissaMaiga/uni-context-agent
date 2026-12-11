import { SOURCE_TYPES, type SourceType } from '@rag/shared';
import { AddSourceDialog, type AddMode } from '../../../../components/admin-add-source.tsx';
import { AdminSourceList } from '../../../../components/admin-source-list.tsx';
import { ActionForm, AdminEmpty, AdminHead, AdminOutcome } from '../../../../components/admin-ui.tsx';
import { CompassIcon } from '../../../../components/icons.tsx';
import { uploadLimitLabel } from '../../../../lib/admin/upload.ts';
import type { TagSummary } from '../../../../lib/admin/store.ts';
import { db } from '../../../../lib/db.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';
import { listSources, loadSourceCatalogue, SOURCE_STATES, type SourceEntry, type SourceQuery, type SourceStateFilter } from '../../../../lib/sources/catalogue.ts';
import { adminContext, first, type Search } from '../data.ts';

// The sources of the knowledge base on one page (architecture.md, Sections 3.1 and 4.1, "Sources as
// the user sees them"): a search and filters by type, status and tag; one flat list with type icons,
// status, last update and tags, a website and the pages it found as separate rows; and the "Add
// source" dialog with its three ways, beside "Discover sources". A source opens on its own page with its guide, metadata, versions, tags, jobs and history.

export const dynamic = 'force-dynamic';

const ADD_MODES: readonly AddMode[] = ['upload', 'link', 'text'];
const oneOf = <T extends string>(values: readonly T[], value: string | undefined): T | undefined => (value !== undefined && (values as readonly string[]).includes(value) ? (value as T) : undefined);

export default async function AdminSourcesPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const { store, csrf } = await adminContext();
  const { locale, t } = await serverI18n();
  const ta = t.admin;
  // A tag by its label in the page language, its slug when the label is empty
  const tagLabel = (tag: TagSummary) => (locale === 'hu' ? tag.labelHu : tag.labelEn) || tag.slug;
  const query: SourceQuery = {
    q: first(params.q)?.trim().slice(0, 200) || undefined,
    type: oneOf<SourceType>(SOURCE_TYPES, first(params.type)),
    state: oneOf<SourceStateFilter>(SOURCE_STATES, first(params.state)),
    tag: first(params.tag)?.slice(0, 64)
  };
  const add = oneOf(ADD_MODES, first(params.add)) ?? null;
  let entries: SourceEntry[] | null = null;
  let tags: TagSummary[] = [];
  try {
    [entries, tags] = await Promise.all([loadSourceCatalogue(db()), store.listTags()]);
  } catch {
    entries = null;
  }
  const filtered = Object.values(query).some(value => value !== undefined);
  const listed = entries ? listSources(entries, query) : null;
  const shown = listed?.length ?? 0;
  const fetchable = entries?.filter(entry => entry.enabled && !entry.frozen && ['page', 'file', 'listing'].includes(entry.registryKind) && (entry.entity !== 'document' || entry.parentId === null)).length ?? 0;
  const own = entries?.filter(entry => !entry.frozen).length ?? 0;
  const byType = new Map<SourceType, number>();
  for (const entry of entries ?? []) byType.set(entry.type, (byType.get(entry.type) ?? 0) + 1);
  return (
    <>
      <AdminHead
        title={ta.sources.title}
        lead={ta.sources.lead}
        actions={
          <>
            <AddSourceDialog csrf={csrf} initial={add} limit={uploadLimitLabel()} tags={tags.map(tag => ({ id: tag.id, label: tagLabel(tag) }))} />
            <a className="button" href="/admin/discover">
              <CompassIcon size={16} />
              <span>{ta.sources.discoverSources}</span>
            </a>
            {fetchable >= 1 && (
              <ActionForm
                action="/api/admin/jobs"
                csrf={csrf}
                next="/admin/sources"
                label={ta.sources.fetchAllEnabled(fetchable)}
                fields={{ stage: 'fetch' }}
                confirm={ta.sources.fetchAllConfirm(fetchable)}
              />
            )}
          </>
        }
      />
      <AdminOutcome notice={first(params.notice)} error={first(params.error)} notices={ta.notices} errors={ta.errors} />
      <form method="get" action="/admin/sources" className="admin-filter" role="search">
        <label className="field admin-filter-wide">
          <span className="field-label">{ta.sources.search}</span>
          <input type="search" name="q" defaultValue={query.q ?? ''} placeholder={ta.sources.titleOrAddress} />
        </label>
        <label className="field">
          <span className="field-label">{ta.sources.type}</span>
          <select name="type" defaultValue={query.type ?? ''}>
            <option value="">{ta.common.any}</option>
            {SOURCE_TYPES.map(type => (
              <option key={type} value={type}>
                {ta.sources.typeLabels[type] ?? type}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{ta.sources.status}</span>
          <select name="state" defaultValue={query.state ?? ''}>
            <option value="">{ta.common.any}</option>
            {SOURCE_STATES.map(state => (
              <option key={state} value={state}>
                {ta.sources.stateLabels[state] ?? state}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{ta.sources.tag}</span>
          <select name="tag" defaultValue={query.tag ?? ''}>
            <option value="">{ta.common.any}</option>
            {tags.map(tag => (
              <option key={tag.id} value={tag.slug}>
                {tagLabel(tag)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button">
          {ta.common.apply}
        </button>
        {filtered && (
          <a className="button button-quiet" href="/admin/sources">
            {ta.common.clear}
          </a>
        )}
      </form>
      {!entries || !listed ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : (
        <>
          <p className="source-counts note">
            {ta.sources.sourceCount(entries.length)}{' '}
            {SOURCE_TYPES.filter(type => byType.has(type))
              .map(type => `${byType.get(type)} ${(byType.get(type) === 1 ? ta.sources.typeCountOne[type] : ta.sources.typeCountMany[type])}`)
              .join(', ')}
            {filtered && `. ${ta.sources.matchFilters(shown)}`}
          </p>
          {own === 0 && !filtered && (
            <AdminEmpty title={ta.sources.noSourceAdded}>
              {ta.sources.noSourceAddedText}
            </AdminEmpty>
          )}
          {filtered && shown === 0 && <AdminEmpty title={ta.sources.noMatch}>{ta.sources.noMatchText}</AdminEmpty>}
          {shown > 0 && <AdminSourceList entries={listed} ta={ta} actions={{ csrf, next: '/admin/sources' }} />}
        </>
      )}
    </>
  );
}
