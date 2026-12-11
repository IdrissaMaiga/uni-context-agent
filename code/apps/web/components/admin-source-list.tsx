import type { SourceType } from '@rag/shared/sources';
import { formatTime } from '../lib/admin/format.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import { FAILING_AFTER, type SourceEntry } from '../lib/sources/catalogue.ts';
import { SourceDeleteAction } from './admin-sources.tsx';
import { TagChips } from './admin-tags.tsx';
import { Badge, statusLabel, type Tone } from './badge.tsx';
import { LockIcon } from './icons.tsx';
import { SourceTypeIcon } from './source-type-icon.tsx';

// The sources of the admin area as one flat list (architecture.md, Section 3.1, "Sources as the
// user sees them"): every source with its type icon, status, last update and tags. A website and the
// pages it discovered are separate rows, each page noting the website it was found on. A source the
// evaluation uses is an ordinary row with a lock: it is read-only.

const STATE_TONES: Readonly<Record<string, Tone>> = {
  active: 'success',
  pending_review: 'warning',
  excluded: 'neutral',
  missing: 'danger',
  website: 'info',
  waiting: 'neutral',
  disabled: 'neutral'
};

export function SourceStateBadges({ entry, ta }: { entry: SourceEntry; ta: Messages['admin'] }) {
  const label = ta.sources.rowStates[entry.state] ?? statusLabel(entry.state);
  const tone = STATE_TONES[entry.state] ?? ('neutral' as Tone);
  return (
    <span className="admin-badges">
      <Badge tone={tone}>{label}</Badge>
      {!entry.isPublic && <Badge tone="accent">{ta.sources.internal}</Badge>}
      {entry.parseFailed && <Badge tone="danger">{ta.sources.parseFailed}</Badge>}
      {entry.consecutiveFailures >= FAILING_AFTER && <Badge tone="danger">{ta.sources.failing(entry.consecutiveFailures)}</Badge>}
    </span>
  );
}

// The lock of a read-only source, with its reason as the tooltip and the accessible name
export function ReadOnlyLock({ size = 14, ta }: { size?: number; ta: Messages['admin'] }) {
  return (
    <span className="source-lock" title={ta.sources.readOnlyLabel} role="img" aria-label={ta.sources.readOnlyLabel}>
      <LockIcon size={size} />
    </span>
  );
}

// Where a source comes from, in one short line
export function sourceOrigin(entry: SourceEntry, ta: Messages['admin']): string {
  if (entry.type === 'text') return ta.sources.pastedText;
  if (!entry.url) return '';
  try {
    const url = new URL(entry.url);
    return `${url.host}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    return entry.url;
  }
}

// The actions column of the list: the deletion of each source but those the evaluation uses
export interface SourceListActions {
  csrf: string;
  // The page the deletion returns to
  next: string;
}

function SourceRow({ entry, ta, actions }: { entry: SourceEntry; ta: Messages['admin']; actions?: SourceListActions | undefined }) {
  const cols = ta.sources.columns;
  return (
    <tr className="source-row">
      <td data-label={cols.source} className="cell-wrap cell-title">
        <span className="source-cell">
          <SourceTypeIcon type={entry.type} />
          <span className="source-cell-text">
            <span className="source-title-line">
              <a href={`/admin/sources/${entry.id}`} className="cell-strong cell-clamp" title={entry.title}>
                {entry.title}
              </a>
              {entry.frozen && <ReadOnlyLock ta={ta} />}
            </span>
            <span className="cell-sub cell-clip" title={entry.url ?? undefined}>
              {sourceOrigin(entry, ta)}
            </span>
            {entry.parentTitle && entry.parentId && (
              <span className="cell-sub source-found-on">
                {ta.sources.foundOn} <a href={`/admin/sources/${entry.parentId}`}>{entry.parentTitle}</a>
              </span>
            )}
          </span>
        </span>
      </td>
      <td data-label={cols.type}>
        {ta.sources.typeLabels[entry.type]}
        {entry.entity === 'website' && <span className="cell-sub">{ta.sources.sourcesFound(entry.childCount ?? 0)}</span>}
      </td>
      <td data-label={cols.status}>
        <SourceStateBadges entry={entry} ta={ta} />
      </td>
      <td data-label={cols.updated} className="cell-when">
        {entry.updatedAt ? formatTime(entry.updatedAt).slice(0, 16) : <span className="note">{ta.common.never}</span>}
        {entry.versionNumber !== null && <span className="cell-sub">{ta.sources.version(entry.versionNumber)}</span>}
      </td>
      <td data-label={cols.tags}>{entry.tags.length > 0 ? <TagChips tags={entry.tags} ta={ta} /> : <span className="note">{ta.common.none}</span>}</td>
      {actions && (
        <td data-label={ta.sourceDelete.columnLabel}>
          {entry.frozen ? <span className="note">{ta.common.readOnly}</span> : <SourceDeleteAction entry={entry} csrf={actions.csrf} next={actions.next} ta={ta} />}
        </td>
      )}
    </tr>
  );
}

export function AdminSourceList({ entries, ta, caption, actions }: { entries: readonly SourceEntry[]; ta: Messages['admin']; caption?: string; actions?: SourceListActions }) {
  const cols = ta.sources.columns;
  return (
    <section className="card admin-card source-group">
      <div className="admin-table-wrap">
        <table className="admin-table admin-table-cards source-table">
          <caption className="admin-visually-hidden">{caption ?? ta.sources.caption}</caption>
          <thead>
            <tr>
              <th>{cols.source}</th>
              <th>{cols.type}</th>
              <th>{cols.status}</th>
              <th>{cols.updated}</th>
              <th>{cols.tags}</th>
              {actions && (
                <th>
                  <span className="admin-visually-hidden">{ta.sourceDelete.columnLabel}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {entries.map(entry => (
              <SourceRow key={entry.id} entry={entry} ta={ta} actions={actions} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
