import { SOURCE_TYPES, type SourceType } from '@rag/shared';
import { discoveryError, discoveryNotice } from '../lib/admin/discovery-handlers.ts';
import { CANDIDATE_STATUSES, DAILY_RUN_LIMIT, MAX_TOPIC_LENGTH, type CandidateSort, type CandidateSummary, type DiscoveryRunSummary } from '../lib/admin/discovery-store.ts';
import { formatDuration, formatTime, pathWith } from '../lib/admin/format.ts';
import { DOCUMENT_TYPES, type TagSummary } from '../lib/admin/store.ts';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import { AdminEmpty } from './admin-ui.tsx';
import { Badge, statusLabel, type Tone } from './badge.tsx';
import { AlertIcon, CheckIcon, CompassIcon, ExternalIcon } from './icons.tsx';
import { SourceTypeIcon } from './source-type-icon.tsx';

// The discovery views of the admin area (architecture.md, Sections 3.1 and 5.1, "Discovery"): the
// form that starts a run, the list of runs, a run's candidates with Accept, Reject and "Accept
// selected", and the form that accepts one candidate with its own name. Every form posts to an
// administrator route and comes back with a notice; the page works without script.

type AdminT = Messages['admin'];

const isSourceType = (value: string): value is SourceType => (SOURCE_TYPES as readonly string[]).includes(value);
export const typeLabel = (type: string, labels: Record<string, string>) => labels[type] ?? type;

const RUN_TONES: Record<string, Tone> = { queued: 'neutral', running: 'info', succeeded: 'success', failed: 'danger', skipped_unchanged: 'neutral' };
const CANDIDATE_TONES: Record<string, Tone> = { proposed: 'accent', accepted: 'success', rejected: 'neutral', duplicate: 'info' };

function resolveErrorTable(table: AdminT['discoveryErrors']): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const [k, v] of Object.entries(table)) {
    resolved[k] = typeof v === 'function' ? v(k === 'discovery_limit' ? DAILY_RUN_LIMIT : MAX_TOPIC_LENGTH) : v;
  }
  return resolved;
}

export function DiscoveryOutcome({ notice, error, ta }: { notice?: string | undefined; error?: string | undefined; ta: AdminT }) {
  const success = discoveryNotice(notice, ta.discoveryNotices);
  const failure = discoveryError(error, resolveErrorTable(ta.discoveryErrors));
  return (
    <>
      {success && (
        <p className="alert alert-success" role="status">
          <CheckIcon />
          <span>{success}</span>
        </p>
      )}
      {failure && (
        <p className="alert alert-error" role="alert">
          <AlertIcon />
          <span>{failure}</span>
        </p>
      )}
    </>
  );
}

export function DiscoveryRunForm({ csrf, busy, ta }: { csrf: string; busy: boolean; ta: AdminT }) {
  const td = ta.discovery;
  return (
    <form method="post" action="/api/admin/discovery" className="admin-form discovery-form">
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value="/admin/discover" />
      <label className="field">
        <span className="field-label">{td.topic}</span>
        <input name="topic" required maxLength={MAX_TOPIC_LENGTH} placeholder={td.topicPlaceholder} />
        <span className="field-hint">{td.topicHint(MAX_TOPIC_LENGTH)}</span>
      </label>
      <label className="admin-check">
        <input type="checkbox" name="includeRejected" value="true" />
        <span>{td.includeRejected}</span>
      </label>
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary" disabled={busy}>
          <CompassIcon size={16} /> {td.startDiscovery}
        </button>
        <span className="field-hint">
          {busy ? td.busyHint : td.idleHint(DAILY_RUN_LIMIT)}
        </span>
      </div>
    </form>
  );
}

const money = (usd: number | undefined, ta: AdminT) => (usd === undefined ? ta.discovery.na : usd < 0.0001 ? ta.discovery.underUsd : ta.discovery.usd(usd.toFixed(4)));

export function DiscoveryRunsTable({ runs, ta }: { runs: DiscoveryRunSummary[]; ta: AdminT }) {
  const td = ta.discovery;
  if (runs.length === 0) return <AdminEmpty title={td.noRunYet}>{td.noRunHint}</AdminEmpty>;
  const cols = td.runsColumns;
  const runLabels = td.runLabels;
  const candidateLabels = td.candidateLabels;
  return (
    <div className="admin-table-wrap">
      <table className="admin-table admin-table-cards">
        <thead>
          <tr>
            <th>{cols.started}</th>
            <th>{cols.topic}</th>
            <th>{cols.status}</th>
            <th>{cols.candidates}</th>
            <th>{cols.requestedBy}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map(run => (
            <tr key={run.id}>
              <td data-label={cols.started}>
                {formatTime(run.createdAt)}
                <span className="cell-sub">{run.status === 'running' ? ta.common.running : formatDuration(run.createdAt, run.finishedAt)}</span>
              </td>
              <td data-label={cols.topic} className="cell-wrap cell-title">
                <a href={`/admin/discover/${run.id}`} className="cell-strong">
                  {run.topic}
                </a>
                {run.options.includeRejected && <span className="cell-sub">{td.rejectedAgain}</span>}
              </td>
              <td data-label={cols.status} className="cell-wrap">
                <Badge tone={RUN_TONES[run.status] ?? 'neutral'}>{runLabels[run.status] ?? statusLabel(run.status)}</Badge>
                {run.error && (
                  <details className="admin-details">
                    <summary>{td.showError}</summary>
                    <p className="admin-error">{run.error}</p>
                  </details>
                )}
              </td>
              <td data-label={cols.candidates}>
                {run.counts.total} {td.found}
                <span className="cell-sub">
                  {run.counts.proposed} {td.open}, {run.counts.accepted} {td.accepted}, {run.counts.rejected} {td.rejected}, {run.counts.duplicate} {td.alreadySources}
                </span>
              </td>
              <td data-label={cols.requestedBy} className="cell-wrap">
                {run.requestedBy?.email ?? td.commandLine}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DiscoveryRunFacts({ run, ta }: { run: DiscoveryRunSummary; ta: AdminT }) {
  const td = ta.discovery;
  const stats = run.stats;
  const fl = td.factLabels;
  const runLabels = td.runLabels;
  return (
    <dl className="admin-facts discovery-facts">
      <div>
        <dt>{fl.status}</dt>
        <dd>
          <Badge tone={RUN_TONES[run.status] ?? 'neutral'}>{runLabels[run.status] ?? statusLabel(run.status)}</Badge>
        </dd>
      </div>
      <div>
        <dt>{fl.started}</dt>
        <dd>
          {formatTime(run.createdAt)}
          {run.finishedAt && <span className="cell-sub"> in {formatDuration(run.createdAt, run.finishedAt)}</span>}
        </dd>
      </div>
      <div>
        <dt>{fl.read}</dt>
        <dd>{stats ? td.readDetail(stats.hosts ?? 0, stats.sitemaps ?? 0, stats.pagesFetched ?? 0, stats.failures ?? 0) : td.notYet}</dd>
      </div>
      <div>
        <dt>{fl.ranked}</dt>
        <dd>{stats ? td.rankedDetail(stats.found ?? 0, stats.embedded ?? 0, money(stats.costUsd, ta)) : td.notYet}</dd>
      </div>
      {stats?.skippedRejected ? (
        <div>
          <dt>{fl.leftOut}</dt>
          <dd>{td.leftOutDetail(stats.skippedRejected)}</dd>
        </div>
      ) : null}
    </dl>
  );
}

export function CandidateFilters({ runId, type, status, sort, ta }: { runId: string; type?: string | undefined; status?: string | undefined; sort?: CandidateSort | undefined; ta: AdminT }) {
  const td = ta.discovery;
  const typeLabels = ta.sources.typeLabels;
  const candidateLabels = td.candidateLabels;
  const path = `/admin/discover/${runId}`;
  return (
    <form method="get" action={path} className="admin-filter">
      <label className="field">
        <span className="field-label">{ta.sources.type}</span>
        <select name="type" defaultValue={type ?? ''}>
          <option value="">{ta.common.any}</option>
          {SOURCE_TYPES.filter(value => value !== 'website').map(value => (
            <option key={value} value={value}>
              {typeLabels[value]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{ta.sources.status}</span>
        <select name="status" defaultValue={status ?? ''}>
          <option value="">{ta.common.any}</option>
          {CANDIDATE_STATUSES.map(value => (
            <option key={value} value={value}>
              {candidateLabels[value] ?? value}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{td.sortBy}</span>
        <select name="sort" defaultValue={sort ?? 'score'}>
          <option value="score">{td.sortRelevance}</option>
          <option value="title">{td.sortTitle}</option>
          <option value="type">{td.sortType}</option>
        </select>
      </label>
      <button type="submit" className="button">
        {ta.common.apply}
      </button>
      {(type || status || (sort && sort !== 'score')) && (
        <a className="button button-quiet" href={path}>
          {ta.common.clear}
        </a>
      )}
    </form>
  );
}

// The fields an accepted source takes: its kind, its category, programmes and tags
function AcceptFields({ tags, single, ta }: { tags: TagSummary[]; single?: { title: string; kind: string }; ta: AdminT }) {
  const td = ta.discovery;
  return (
    <>
      {single && (
        <label className="field">
          <span className="field-label">{td.nameLabel}</span>
          <input name="name" maxLength={200} defaultValue={single.title} required />
        </label>
      )}
      <label className="field">
        <span className="field-label">{td.addAs}</span>
        <select name="kind" defaultValue={single?.kind ?? 'auto'}>
          {!single && <option value="auto">{td.addAsAuto}</option>}
          <option value="page">{td.addAsPage}</option>
          <option value="file">{td.addAsFile}</option>
          <option value="listing">{td.addAsWebsite}</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">{td.categoryLabel}</span>
        <select name="documentType" defaultValue="">
          <option value="">{ta.components.procedureDefault}</option>
          {DOCUMENT_TYPES.map(type => (
            <option key={type} value={type}>
              {ta.components.categories[type] ?? statusLabel(type)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{td.programmesLabel}</span>
        <textarea name="programmes" rows={2} placeholder={td.programmesPlaceholder} />
      </label>
      <label className="field">
        <span className="field-label">{td.newSources}</span>
        <select name="reviewPolicy" defaultValue="review">
          <option value="review">{td.waitForReview}</option>
          <option value="auto">{td.servedOnceFetched}</option>
        </select>
      </label>
      {tags.length > 0 && (
        <fieldset className="admin-fieldset admin-fieldset-inline">
          <legend>{ta.tags.tagsFieldset}</legend>
          {tags.map(tag => (
            <label key={tag.id} className="admin-check">
              <input type="checkbox" name="tagIds" value={tag.id} />
              <span>{tag.labelEn}</span>
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}

const scoreLabel = (score: number) => `${Math.round(score * 100)}`;

export function CandidatesTable({ run, candidates, tags, csrf, next, ta }: { run: DiscoveryRunSummary; candidates: CandidateSummary[]; tags: TagSummary[]; csrf: string; next: string; ta: AdminT }) {
  const td = ta.discovery;
  const typeLabels = ta.sources.typeLabels;
  const candidateLabels = td.candidateLabels;
  const originLabels = td.originLabels;
  const cols = td.candidateColumns;
  if (candidates.length === 0) {
    return (
      <AdminEmpty title={run.status === 'queued' || run.status === 'running' ? td.notFinished : td.noCandidateMatch}>
        {run.status === 'queued' || run.status === 'running' ? td.notFinishedHint : td.noCandidateHint}
      </AdminEmpty>
    );
  }
  const open = candidates.filter(candidate => candidate.status === 'proposed').length;
  const formId = 'discovery-bulk';
  return (
    <>
      <div className="admin-table-wrap">
        <table className="admin-table admin-table-cards discovery-table">
          <thead>
            <tr>
              <th>
                <span className="admin-visually-hidden">{cols.select}</span>
              </th>
              <th>{cols.candidate}</th>
              <th>{cols.relevance}</th>
              <th>{cols.status}</th>
              <th>{cols.actions}</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map(candidate => {
              const decidable = candidate.status === 'proposed' || candidate.status === 'rejected';
              return (
                <tr key={candidate.id} className={`discovery-${candidate.status}`}>
                  <td data-label={cols.select}>
                    {decidable && <input type="checkbox" name="candidateIds" value={candidate.id} form={formId} aria-label={td.selectLabel(candidate.title)} />}
                  </td>
                  <td data-label={cols.candidate} className="cell-wrap cell-title">
                    <span className="discovery-title">
                      <SourceTypeIcon type={isSourceType(candidate.type) ? candidate.type : 'web_page'} size={16} />
                      <a href={candidate.url} target="_blank" rel="noopener noreferrer" className="cell-strong">
                        {candidate.title}
                        <ExternalIcon size={13} />
                      </a>
                    </span>
                    <span className="cell-sub discovery-url">{candidate.url}</span>
                    {candidate.snippet && <span className="discovery-snippet">{candidate.snippet}</span>}
                    <span className="cell-sub">
                      {typeLabel(candidate.type, typeLabels)}, {td.foundThrough(originLabels[candidate.origin] ?? candidate.origin)}
                    </span>
                  </td>
                  <td data-label={cols.relevance}>
                    <span className="discovery-score" title={td.cosine(candidate.score.toFixed(4))}>
                      {scoreLabel(candidate.score)}
                    </span>
                  </td>
                  <td data-label={cols.status} className="cell-wrap">
                    <Badge tone={CANDIDATE_TONES[candidate.status] ?? 'neutral'}>{candidateLabels[candidate.status] ?? candidate.status}</Badge>
                    {candidate.sourceId && (
                      <a className="cell-sub" href={`/admin/sources/${candidate.sourceId}`}>
                        {td.openSource}
                      </a>
                    )}
                  </td>
                  <td data-label={cols.actions} className="discovery-actions">
                    {decidable && (
                      <a className="button button-small button-primary" href={`/admin/discover/${run.id}/accept/${candidate.id}`}>
                        {td.accept}
                      </a>
                    )}
                    {candidate.status === 'proposed' && (
                      <button type="submit" className="button button-small" form={`reject-${candidate.id}`}>
                        {td.reject}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {candidates
        .filter(candidate => candidate.status === 'proposed')
        .map(candidate => (
          <form key={candidate.id} id={`reject-${candidate.id}`} method="post" action={`/api/admin/discovery/${run.id}/reject`} hidden>
            <input type="hidden" name={CSRF_FIELD} value={csrf} />
            <input type="hidden" name="next" value={next} />
            <input type="hidden" name="candidateIds" value={candidate.id} />
          </form>
        ))}
      <section className="card admin-card admin-form-card discovery-bulk">
        <header className="admin-card-head">
          <h2>{td.acceptSelected}</h2>
        </header>
        <p className="field-hint">
          {td.openCount(open)} {td.acceptHint}
        </p>
        <form id={formId} method="post" action={`/api/admin/discovery/${run.id}/accept`} className="admin-form">
          <input type="hidden" name={CSRF_FIELD} value={csrf} />
          <input type="hidden" name="next" value={next} />
          <AcceptFields tags={tags} ta={ta} />
          <div className="admin-form-actions">
            <button type="submit" className="button button-primary">
              {td.acceptSelected}
            </button>
            <button type="submit" className="button" name="decision" value="reject">
              {td.rejectSelected}
            </button>
          </div>
        </form>
      </section>
    </>
  );
}

export function AcceptCandidateForm({ run, candidate, tags, csrf, ta }: { run: DiscoveryRunSummary; candidate: CandidateSummary; tags: TagSummary[]; csrf: string; ta: AdminT }) {
  const td = ta.discovery;
  const kind = ['pdf', 'word', 'spreadsheet', 'text'].includes(candidate.type) ? 'file' : 'page';
  return (
    <form method="post" action={`/api/admin/discovery/${run.id}/accept`} className="admin-form">
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value={`/admin/discover/${run.id}`} />
      <input type="hidden" name="candidateIds" value={candidate.id} />
      <p className="discovery-title">
        <SourceTypeIcon type={isSourceType(candidate.type) ? candidate.type : 'web_page'} size={16} />
        <a href={candidate.url} target="_blank" rel="noopener noreferrer">
          {candidate.url}
        </a>
      </p>
      <AcceptFields tags={tags} single={{ title: candidate.title, kind }} ta={ta} />
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {td.addAsSource}
        </button>
        <a className="button button-quiet" href={pathWith(`/admin/discover/${run.id}`, {})}>
          {ta.common.cancel}
        </a>
      </div>
    </form>
  );
}
