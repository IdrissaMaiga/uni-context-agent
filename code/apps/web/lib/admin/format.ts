import type { Messages } from '../i18n/messages.ts';
import type { JobSummary } from './store.ts';

// Formatting of the admin page's tables (architecture.md, Section 3.1): times in the university's
// time zone, short ids and hashes, the validity window of a document and the scope of a job.

export type EventSummaries = Messages['admin']['eventSummaries'];

const TIME = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Budapest',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
});

export function formatTime(date: Date | string | null | undefined): string {
  return date ? TIME.format(new Date(date)) : '';
}

export function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : '';
}

export function shortHash(hash: string): string {
  return hash.slice(0, 12);
}

export function formatValidity(from: string | null, to: string | null, es: EventSummaries): string {
  if (from && to) return es.validityRange(from, to);
  if (from) return es.validityFrom(from);
  if (to) return es.validityUntil(to);
  return '';
}

export function formatInterval(minutes: number | null, es: EventSummaries): string {
  if (minutes === null) return es.manual;
  if (minutes % 1440 === 0) return `${minutes / 1440} d`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${minutes} min`;
}

export function jobScope(job: Pick<JobSummary, 'sourceId' | 'sourceName' | 'documentId' | 'documentTitle'>, es: EventSummaries): string {
  if (job.documentId) return es.jobScope(job.documentTitle ?? shortId(job.documentId));
  if (job.sourceId) return es.jobScope(job.sourceName ?? shortId(job.sourceId));
  return es.wholeCorpus;
}

export function formatDetail(detail: unknown): string {
  return detail === null || detail === undefined ? '' : JSON.stringify(detail, null, 2);
}

export type FormatLabels = Record<string, string>;

export const fieldLabel = (field: string, labels: FormatLabels) => labels[field] ?? field;
const fieldList = (fields: readonly string[], labels: FormatLabels) => fields.map(f => fieldLabel(f, labels)).join(', ');

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// One readable line for a registry event (architecture.md, Section 4.3); the raw detail stays behind a disclosure
export function summariseEvent(event: { subject: string; action: string; detail: unknown }, es: EventSummaries, labels: FormatLabels): string {
  const detail = (event.detail && typeof event.detail === 'object' ? event.detail : {}) as Record<string, unknown>;
  const keys = (value: unknown) => (value && typeof value === 'object' ? Object.keys(value) : []);
  const status = typeof detail.status === 'number' ? ` (HTTP ${detail.status})` : '';
  switch (event.action) {
    case 'created':
      if (event.subject === 'source') return typeof detail.kind === 'string' && typeof detail.location === 'string' ? es.sourceAdded(detail.kind, detail.location) : es.sourceAddedShort;
      if (event.subject === 'tag') return typeof detail.slug === 'string' ? es.tagAdded(detail.slug) : es.tagAddedShort;
      if (event.subject === 'discovery') return typeof detail.topic === 'string' ? es.discoveryStarted(detail.topic) : es.discoveryStartedShort;
      return es.sourceRegistered;
    case 'enabled':
      return es.sourceEnabled;
    case 'edited': {
      if (event.subject === 'user') {
        const role = (detail.changes as Record<string, { from?: unknown; to?: unknown }> | undefined)?.role;
        if (role && typeof role.from === 'string' && typeof role.to === 'string') return es.roleChanged(fieldLabel(role.from, labels), fieldLabel(role.to, labels));
        return es.passwordReset(typeof detail.sessionsEnded === 'number' ? detail.sessionsEnded : 0);
      }
      if (detail.derived) {
        const derived = keys(detail.derived);
        const locked = Array.isArray(detail.locked) ? (detail.locked as string[]) : [];
        const parts = [derived.length > 0 ? es.metadataDerived(fieldList(derived, labels)) : es.metadataDerivedShort];
        if (locked.length > 0) parts.push(es.keptAsEdited(fieldList(locked, labels)));
        return parts.join('; ');
      }
      const changed = keys(detail.changes);
      if (event.subject === 'tag') {
        const jobs = typeof detail.jobs === 'number' ? `; ${es.reindexJobs(detail.jobs as number)}` : '';
        return `${es.tagEdited(fieldList(changed, labels))}${jobs}`;
      }
      if (event.subject === 'document') {
        const unlocked = Array.isArray(detail.unlocked) ? (detail.unlocked as string[]) : [];
        const parts = [changed.length > 0 ? es.metadataEdited(fieldList(changed, labels)) : es.metadataLocksChanged];
        if (unlocked.length > 0) parts.push(es.returnedToDerivation(fieldList(unlocked, labels)));
        if (detail.jobId) parts.push(es.reindexQueued);
        return parts.join('; ');
      }
      const enabled = (detail.changes as Record<string, { to?: unknown }> | undefined)?.enabled;
      if (changed.length === 1 && enabled?.to === true) return es.sourceEnabled;
      if (detail.action === 'fetch_requested') return es.fetchRequested;
      if (typeof detail.action === 'string') return `${detail.action.replaceAll('_', ' ')}`.replace(/^./u, c => c.toUpperCase());
      return changed.length > 0 ? es.sourceEdited(fieldList(changed, labels)) : es.sourceEditedShort;
    }
    case 'disabled':
      return es.sourceDisabled;
    case 'fetched':
      if (detail.requested) return typeof detail.tag === 'string' ? es.fetchRequestedTag(detail.tag) : es.fetchRequested;
      if (typeof detail.links === 'number') {
        const count = (name: string) => (typeof detail[name] === 'number' ? (detail[name] as number) : 0);
        const failed = count('failed') > 0 ? `, ${es.listingFailed(count('failed'))}` : '';
        const discovery = detail.jobId ? `; ${es.discoveryJobQueued}` : '';
        return `${es.listingChecked(status, detail.links as number, count('gained'), count('changed'), count('lost'))}${failed}${discovery}`;
      }
      if (detail.restored) return es.answeringAgain(status);
      return es.fetched(status);
    case 'unchanged':
      return es.checked(status);
    case 'changed': {
      const version = typeof detail.version === 'number' ? String(detail.version) : '';
      const size = typeof detail.bytes === 'number' ? `, ${formatBytes(detail.bytes)}` : '';
      const type = typeof detail.mimeType === 'string' ? ` (${detail.mimeType.split(';')[0]}${size})` : '';
      return es.newVersion(version, type);
    }
    case 'discovered':
      return detail.reviewPolicy === 'review' ? es.discoveredReview : es.discoveredShort;
    case 'approved':
      return typeof detail.from === 'string' ? es.approved(detail.from.replaceAll('_', ' ')) : es.approvedShort;
    case 'excluded':
      return typeof detail.from === 'string' ? es.excluded(detail.from.replaceAll('_', ' ')) : es.excludedShort;
    case 'missing':
      return detail.delisted ? es.missingDelisted : es.missing404;
    case 'failed':
      if (typeof detail.error === 'string') return es.checkFailed(detail.error);
      return es.checkFailedStatus(status, typeof detail.consecutive === 'number' ? `, ${es.inARow(detail.consecutive as number)}` : '');
    case 'uploaded':
      if (typeof detail.snapshot === 'string') return es.registeredSnapshot(detail.snapshot);
      return es.versionUploaded(
        typeof detail.version === 'number' ? `${detail.version}` : '',
        typeof detail.format === 'string' ? ` (${detail.format.toUpperCase()}${typeof detail.bytes === 'number' ? `, ${formatBytes(detail.bytes)}` : ''})` : ''
      );
    case 'reindexed':
      if (detail.retry) return es.retryRequested(typeof detail.version === 'number' ? String(detail.version) : '');
      if (event.subject === 'corpus') return es.corpusReindex;
      return typeof detail.tag === 'string' ? es.reindexRequestedTag(detail.tag) : es.reindexRequested;
    case 'deleted':
      if (event.subject === 'user') return es.accountRemoved(typeof detail.role === 'string' ? fieldLabel(detail.role, labels) : '');
      if (event.subject === 'source' && typeof detail.name === 'string') return es.sourceDeleted(detail.name, typeof detail.documents === 'number' ? detail.documents : 0);
      if (event.subject === 'document' && typeof detail.title === 'string' && !detail.cleanup) return `${es.deleted}: ${detail.title}`;
      if (event.subject === 'tag') return typeof detail.slug === 'string' ? es.tagRemoved(detail.slug) : es.tagRemovedShort;
      if (detail.cleanup) return detail.reason === 'never_current'
        ? `${es.versionCleanup(typeof detail.version === 'number' ? String(detail.version) : '')} ${es.neverCurrent}`.replace('  ', ' ')
        : es.supersededCleanup(typeof detail.version === 'number' ? String(detail.version) : '');
      return es.deleted;
    case 'accepted':
      return typeof detail.url === 'string' ? es.candidateAccepted(detail.url) : es.candidateAcceptedShort;
    case 'rejected':
      return typeof detail.url === 'string' ? es.candidateRejected(detail.url) : es.candidateRejectedShort;
    case 'tagged':
      return typeof detail.tag === 'string' ? es.tagAttached(detail.tag) : es.tagAttachedShort;
    case 'untagged':
      return typeof detail.tag === 'string' ? es.tagTakenOff(detail.tag) : es.tagTakenOffShort;
    default:
      return event.action;
  }
}

export function formatDuration(start: Date | string | null, end: Date | string | null): string {
  if (!start || !end) return '';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 1000) return `${ms} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 120) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 6) / 10} h`;
}

// A path of the admin pages with the given query values; empty values are left out
export function pathWith(path: string, values: Record<string, string | number | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
