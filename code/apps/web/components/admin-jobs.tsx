import { formatDuration, formatTime, jobScope } from '../lib/admin/format.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import type { JobSummary } from '../lib/admin/store.ts';
import { AdminEmpty } from './admin-ui.tsx';
import { Badge, statusLabel, type Tone } from './badge.tsx';

// The ingestion jobs of the admin area (architecture.md, Sections 3.1 and 4.3): a short list for
// the overview and the paginated table of the jobs view. A failed job shows its error on demand.

type AdminT = Messages['admin'];

export const JOB_TONES: Record<string, Tone> = { queued: 'neutral', running: 'info', succeeded: 'success', failed: 'danger', skipped_unchanged: 'neutral' };

export const jobStatusLabel = (status: string, ta: AdminT) => ta.jobs.statusLabels[status] ?? statusLabel(status);

function ScopeLink({ job, ta }: { job: JobSummary; ta: AdminT }) {
  if (job.documentId) return <a href={`/admin/sources/${job.documentId}`}>{jobScope(job, ta.eventSummaries)}</a>;
  if (job.sourceId) return <a href={`/admin/sources/${job.sourceId}`}>{jobScope(job, ta.eventSummaries)}</a>;
  return <>{jobScope(job, ta.eventSummaries)}</>;
}

export function AdminJobList({ jobs, ta }: { jobs: JobSummary[]; ta: AdminT }) {
  if (jobs.length === 0) return <AdminEmpty title={ta.jobs.noJobRun}>{ta.jobs.noJobRunHint}</AdminEmpty>;
  return (
    <ul className="admin-list">
      {jobs.map(job => (
        <li key={job.id}>
          <Badge tone={JOB_TONES[job.status] ?? 'neutral'}>{jobStatusLabel(job.status, ta)}</Badge>
          <span className="admin-list-main">
            <strong>{ta.jobs.stageLabels[job.stage] ?? job.stage}</strong> <ScopeLink job={job} ta={ta} />
          </span>
          <span className="admin-list-time">{formatTime(job.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}

export function AdminJobsTable({ jobs, ta }: { jobs: JobSummary[]; ta: AdminT }) {
  const cols = ta.jobs.columns;
  return (
    <div className="admin-table-wrap">
      <table className="admin-table admin-table-cards">
        <thead>
          <tr>
            <th>{cols.created}</th>
            <th>{cols.job}</th>
            <th>{cols.status}</th>
            <th>{cols.result}</th>
            <th>{cols.requestedBy}</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map(job => (
            <tr key={job.id} className={`admin-status-${job.status}`}>
              <td data-label={cols.created}>
                <span title={job.id}>{formatTime(job.createdAt)}</span>
                <span className="cell-sub">{job.status === 'running' ? ta.common.running : formatDuration(job.startedAt, job.finishedAt)}</span>
              </td>
              <td data-label={cols.job} className="cell-wrap cell-title">
                <span className="cell-strong">{ta.jobs.stageLabels[job.stage] ?? job.stage}</span> <ScopeLink job={job} ta={ta} />
                {(job.chunkConfiguration || job.embeddingConfiguration) && <span className="cell-sub">{[job.chunkConfiguration, job.embeddingConfiguration].filter(Boolean).join(` ${ta.jobs.with} `)}</span>}
              </td>
              <td data-label={cols.status} className="cell-wrap">
                <Badge tone={JOB_TONES[job.status] ?? 'neutral'}>{jobStatusLabel(job.status, ta)}</Badge>
                {job.error && (
                  <details className="admin-details">
                    <summary>{job.status === 'failed' ? ta.jobs.showError : ta.jobs.showReason}</summary>
                    <p className="admin-error">{job.error}</p>
                  </details>
                )}
              </td>
              <td data-label={cols.result}>
                {ta.jobs.sourceCount(job.documentsCount)}
                <span className="cell-sub">{ta.jobs.chunksCount(job.chunksCount)}</span>
              </td>
              <td data-label={cols.requestedBy} className="cell-wrap">
                {job.requestedBy?.email ?? (ta.jobs.triggerLabels[job.trigger] ?? job.trigger)}
                {job.requestedBy && <span className="cell-sub">{ta.jobs.triggerLabels[job.trigger] ?? job.trigger}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
