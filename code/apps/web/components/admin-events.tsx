import { formatDetail, formatTime, summariseEvent } from '../lib/admin/format.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import type { EventSummary } from '../lib/admin/store.ts';
import { AdminEmpty } from './admin-ui.tsx';
import { Badge, type Tone } from './badge.tsx';

// The change history of the admin area (architecture.md, Sections 3.1 and 4.3): each registry event
// as one readable line with its subject and actor, the raw detail only behind a disclosure

type AdminT = Messages['admin'];

const ACTION_TONES: Record<string, Tone> = {
  created: 'info',
  edited: 'info',
  enabled: 'success',
  tagged: 'accent',
  untagged: 'neutral',
  uploaded: 'success',
  disabled: 'neutral',
  changed: 'success',
  approved: 'success',
  discovered: 'warning',
  excluded: 'neutral',
  missing: 'danger',
  failed: 'danger',
  deleted: 'neutral',
  reindexed: 'accent',
  fetched: 'accent',
  accepted: 'success',
  rejected: 'neutral'
};

function subjectHref(event: EventSummary): string | null {
  // A deleted source or account has no page any more
  if (event.subject === 'source' || event.subject === 'document') return event.action === 'deleted' && event.subjectName === null ? null : `/admin/sources/${event.subjectId}`;
  if (event.subject === 'user') return event.subjectName === null ? null : `/admin/users?q=${encodeURIComponent(event.subjectName)}`;
  if (event.subject === 'corpus') return '/admin/jobs';
  if (event.subject === 'discovery') return `/admin/discover/${event.subjectId}`;
  if (event.subject === 'tag' && event.action !== 'deleted') return `/admin/tags/${event.subjectId}`;
  return null;
}

function Subject({ event, removed, label }: { event: EventSummary; removed: string; label: string }) {
  const name = event.subjectName ?? `${label} ${event.subjectId.slice(0, 8)} ${removed}`;
  const href = subjectHref(event);
  return href ? (
    <a href={href} className="admin-subject" title={event.subjectId}>
      {name}
    </a>
  ) : (
    <span className="admin-subject" title={event.subjectId}>
      {name}
    </span>
  );
}

const actorOf = (event: EventSummary, ta: AdminT) => (event.actor === 'fetcher' ? ta.history.fetcher : (event.actorEmail ?? ta.history.anAdministrator));

export function AdminEventList({ events, ta }: { events: EventSummary[]; ta: AdminT }) {
  if (events.length === 0) return <AdminEmpty title={ta.history.noChangeYet}>{ta.history.noChangeHint}</AdminEmpty>;
  return (
    <ul className="admin-list">
      {events.map(event => (
        <li key={event.id}>
          <Badge tone={ACTION_TONES[event.action] ?? 'neutral'}>{ta.history.actionLabels[event.action] ?? event.action}</Badge>
          <span className="admin-list-main">
            <Subject event={event} removed={ta.history.removed} label={ta.history.subjectLabels[event.subject] ?? event.subject} />: {summariseEvent(event, ta.eventSummaries, ta.formatLabels)}
          </span>
          <span className="admin-list-time">{formatTime(event.at)}</span>
        </li>
      ))}
    </ul>
  );
}

export function AdminEventsTable({ events, ta }: { events: EventSummary[]; ta: AdminT }) {
  const cols = ta.history.columns;
  return (
    <div className="admin-table-wrap">
      <table className="admin-table admin-table-cards">
        <thead>
          <tr>
            <th>{cols.when}</th>
            <th>{cols.action}</th>
            <th>{cols.subject}</th>
            <th>{cols.whatHappened}</th>
          </tr>
        </thead>
        <tbody>
          {events.map(event => (
            <tr key={event.id}>
              <td data-label={cols.when} className="cell-when">
                {formatTime(event.at)}
                <span className="cell-sub">{ta.history.by(actorOf(event, ta))}</span>
              </td>
              <td data-label={cols.action}>
                <Badge tone={ACTION_TONES[event.action] ?? 'neutral'}>{ta.history.actionLabels[event.action] ?? event.action}</Badge>
              </td>
              <td data-label={cols.subject} className="cell-wrap cell-title">
                <span className="cell-sub">{ta.history.subjectLabels[event.subject] ?? event.subject}</span>
                <Subject event={event} removed={ta.history.removed} label={ta.history.subjectLabels[event.subject] ?? event.subject} />
              </td>
              <td data-label={cols.whatHappened} className="cell-wrap cell-summary">
                {summariseEvent(event, ta.eventSummaries, ta.formatLabels)}
                {event.detail !== null && event.detail !== undefined && (
                  <details className="admin-details">
                    <summary>{ta.common.details}</summary>
                    <pre className="admin-raw">{formatDetail(event.detail)}</pre>
                  </details>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
