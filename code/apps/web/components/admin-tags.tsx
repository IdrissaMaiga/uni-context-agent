import { formatTime } from '../lib/admin/format.ts';
import type { TagRef, TagSummary } from '../lib/admin/store.ts';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import { ActionForm, AdminEmpty } from './admin-ui.tsx';

// The tag library of the admin area (architecture.md, Sections 3.1 and 4.1): tags with Hungarian
// and English labels, a group, a description and a colour; the chips that show them on sources and
// documents; the form that adds or edits one; and the picker that sets the whole tag set of a
// source or a document against its version. A document carries its own tags and inherits those of
// its source; the picker shows the inherited ones as fixed.

export const TAG_GROUPS = ['topic', 'audience', 'unit'] as const;

export function TagChip({ tag, inherited = false, fromSourceLabel }: { tag: TagRef; inherited?: boolean; fromSourceLabel?: string }) {
  return (
    <span className={`tag-chip${inherited ? ' tag-chip-inherited' : ''}`} title={`${tag.labelHu} / ${tag.labelEn}${inherited && fromSourceLabel ? ` ${fromSourceLabel}` : ''}`}>
      <span className="tag-dot" style={tag.colour ? { background: tag.colour } : undefined} aria-hidden="true" />
      {tag.slug}
    </span>
  );
}

export function TagChips({ tags, inherited = [], ta }: { tags: TagRef[]; inherited?: TagRef[]; ta: Messages['admin'] }) {
  if (tags.length === 0 && inherited.length === 0) return <span className="note">{ta.tags.noTags}</span>;
  return (
    <span className="tag-chips">
      {inherited.map(tag => (
        <TagChip key={`i-${tag.id}`} tag={tag} inherited fromSourceLabel={ta.tags.fromSource} />
      ))}
      {tags.map(tag => (
        <TagChip key={tag.id} tag={tag} />
      ))}
    </span>
  );
}

export function AdminTagTable({ tags, csrf, ta }: { tags: TagSummary[]; csrf: string; ta: Messages['admin'] }) {
  if (tags.length === 0) {
    return <AdminEmpty title={ta.tags.emptyLibrary}>{ta.tags.emptyLibraryHint}</AdminEmpty>;
  }
  const cols = ta.tags.columns;
  return (
    <div className="admin-table-wrap">
      <table className="admin-table admin-table-cards">
        <thead>
          <tr>
            <th>{cols.tag}</th>
            <th>{cols.labels}</th>
            <th>{cols.group}</th>
            <th>{cols.carriedBy}</th>
            <th>
              <span className="admin-visually-hidden">{cols.actions}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {tags.map(tag => (
            <tr key={tag.id}>
              <td data-label={cols.tag} className="cell-title">
                <a href={`/admin/tags/${tag.id}`} className="cell-strong">
                  <TagChip tag={tag} />
                </a>
                {tag.description && <span className="cell-sub cell-clamp">{tag.description}</span>}
              </td>
              <td data-label={cols.labels} className="cell-wrap">
                <span lang="hu">{tag.labelHu}</span>
                <span className="cell-sub" lang="en">
                  {tag.labelEn}
                </span>
              </td>
              <td data-label={cols.group}>{tag.group ?? <span className="note">{ta.common.none}</span>}</td>
              <td data-label={cols.carriedBy}>
                <a href={`/admin/sources?tag=${tag.slug}`}>
                  {ta.tags.sourceCount(tag.sources)}
                </a>
                <span className="cell-sub">
                  <a href={`/admin/sources?tag=${tag.slug}`}>
                    {ta.tags.sourcesOnOwn(tag.documents)}
                  </a>
                </span>
              </td>
              <td data-label={cols.actions}>
                <span className="admin-row-actions">
                  <a className="button button-small" href={`/admin/tags/${tag.id}`}>
                    {ta.common.edit}
                  </a>
                  {tag.sources > 0 && (
                    <>
                      <ActionForm action="/api/admin/jobs" csrf={csrf} next="/admin/tags" label={ta.tags.fetchTagged} tone="primary" fields={{ stage: 'fetch', tag: tag.slug }} confirm={ta.tags.fetchTaggedConfirm(tag.slug)} />
                      <ActionForm action="/api/admin/jobs" csrf={csrf} next="/admin/tags" label={ta.tags.reindexTagged} fields={{ stage: 'index', tag: tag.slug }} confirm={ta.tags.reindexTaggedConfirm(tag.slug)} />
                    </>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminTagForm({ tag, csrf, ta }: { tag?: TagSummary; csrf: string; ta: Messages['admin'] }) {
  const editing = tag !== undefined;
  return (
    <form method="post" action={editing ? `/api/admin/tags/${tag.id}` : '/api/admin/tags'} className="admin-form">
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value={editing ? `/admin/tags/${tag.id}` : '/admin/tags'} />
      {editing && <input type="hidden" name="version" value={tag.version} />}
      <div className="admin-form-row">
        <label className="field">
          <span className="field-label">{ta.tags.slug}</span>
          <input name="slug" required maxLength={63} pattern="[a-z0-9][a-z0-9\-]{0,62}" defaultValue={tag?.slug ?? ''} placeholder="exams" />
          <span className="field-hint">{ta.tags.slugHint}{editing && ` ${ta.tags.slugChangeHint}`}</span>
        </label>
        <label className="field">
          <span className="field-label">{ta.tags.group}</span>
          <input name="group" maxLength={50} list="tag-groups" defaultValue={tag?.group ?? ''} placeholder="topic" />
          <datalist id="tag-groups">
            {TAG_GROUPS.map(group => (
              <option key={group} value={group} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="admin-form-row">
        <label className="field">
          <span className="field-label">{ta.tags.hungarianLabel}</span>
          <input name="labelHu" lang="hu" required maxLength={100} defaultValue={tag?.labelHu ?? ''} placeholder="Vizsgák" />
        </label>
        <label className="field">
          <span className="field-label">{ta.tags.englishLabel}</span>
          <input name="labelEn" lang="en" required maxLength={100} defaultValue={tag?.labelEn ?? ''} placeholder="Exams" />
        </label>
      </div>
      <label className="field">
        <span className="field-label">{ta.tags.description}</span>
        <textarea name="description" rows={2} maxLength={500} defaultValue={tag?.description ?? ''} placeholder={ta.tags.descriptionPlaceholder} />
      </label>
      <label className="field admin-field-narrow">
        <span className="field-label">{ta.tags.colour}</span>
        <input name="colour" maxLength={7} pattern="#[0-9a-fA-F]{6}" defaultValue={tag?.colour ?? ''} placeholder="#2b3a8f" />
        <span className="field-hint">{ta.tags.colourHint}</span>
      </label>
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {editing ? ta.tags.saveTag : ta.tags.addTagSubmit}
        </button>
        {editing && (
          <a className="button button-quiet" href="/admin/tags">
            {ta.common.cancel}
          </a>
        )}
      </div>
    </form>
  );
}

// The whole tag set of a source or a document, saved against its version
export function AdminTagPicker({
  action,
  csrf,
  next,
  version,
  library,
  selected,
  inherited = [],
  ta
}: {
  action: string;
  csrf: string;
  next: string;
  version: number;
  library: TagSummary[];
  selected: TagRef[];
  inherited?: TagRef[];
  ta: Messages['admin'];
}) {
  if (library.length === 0) {
    return (
      <p className="note">
        {ta.tags.emptyPicker} <a href="/admin/tags">{ta.tags.emptyPickerLink}</a> {ta.tags.emptyPickerSuffix}
      </p>
    );
  }
  const chosen = new Set(selected.map(tag => tag.id));
  const fromSource = new Set(inherited.map(tag => tag.id));
  return (
    <form method="post" action={action} className="admin-form admin-tag-picker">
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="version" value={version} />
      <fieldset className="admin-fieldset">
        <legend>{ta.tags.tagsFieldset}</legend>
        <div className="admin-tag-grid">
          {library.map(tag => (
            <label key={tag.id} className="admin-check">
              <input type="checkbox" name="tagIds" value={tag.id} defaultChecked={chosen.has(tag.id)} disabled={fromSource.has(tag.id) && !chosen.has(tag.id)} />
              <span>
                <TagChip tag={tag} inherited={fromSource.has(tag.id)} fromSourceLabel={ta.tags.fromSource} /> <span lang="hu">{tag.labelHu}</span>
                {fromSource.has(tag.id) && <span className="note"> {ta.tags.fromSource}</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="admin-form-actions">
        <button type="submit" className="button">
          {ta.tags.saveTags}
        </button>
        <span className="field-hint">{ta.tags.saveTagsHint}</span>
      </div>
    </form>
  );
}

export function TagFacts({ tag, ta }: { tag: TagSummary; ta: Messages['admin'] }) {
  return (
    <div className="admin-facts-row">
      <TagChip tag={tag} />
      <span>
        {ta.tags.onRegistryEntries(tag.sources)}, {ta.tags.sourcesOnOwn(tag.documents)}
      </span>
      <span>{ta.tags.versionLabel(tag.version)}</span>
      <span>{ta.tags.changed(formatTime(tag.updatedAt))}</span>
    </div>
  );
}
