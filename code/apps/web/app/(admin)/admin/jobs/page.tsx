import { AdminJobsTable, jobStatusLabel } from '../../../../components/admin-jobs.tsx';
import { AdminEmpty, AdminHead, AdminOutcome, AdminPager } from '../../../../components/admin-ui.tsx';
import { JobsQuery, PAGE_SIZE } from '../../../../lib/admin/request.ts';
import { JOB_STATUSES, type JobSummary, type Page } from '../../../../lib/admin/store.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';
import { adminContext, first, queryOf, type Search } from '../data.ts';

// The ingestion jobs (architecture.md, Sections 3.1 and 4.3), newest first, 25 to a page, filtered by status

export const dynamic = 'force-dynamic';

export default async function AdminJobsPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const { store } = await adminContext();
  const { t } = await serverI18n();
  const ta = t.admin;
  const parsed = JobsQuery.safeParse(queryOf(params, ['status', 'page']));
  const page = parsed.success ? parsed.data.page : 1;
  const status = parsed.success ? parsed.data.status : undefined;
  let jobs: Page<JobSummary> | null = null;
  try {
    jobs = await store.listJobs({ status }, { page, pageSize: PAGE_SIZE });
  } catch {
    jobs = null;
  }
  return (
    <>
      <AdminHead
        title={ta.jobs.title}
        lead={ta.jobs.lead}
      />
      <AdminOutcome notice={first(params.notice)} error={first(params.error)} notices={ta.notices} errors={ta.errors} />
      <form method="get" action="/admin/jobs" className="admin-filter">
        <label className="field">
          <span className="field-label">{ta.sources.status}</span>
          <select name="status" defaultValue={status ?? ''}>
            <option value="">{ta.common.any}</option>
            {JOB_STATUSES.map(value => (
              <option key={value} value={value}>
                {jobStatusLabel(value, ta)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button">
          {ta.common.filter}
        </button>
        {status && (
          <a className="button button-quiet" href="/admin/jobs">
            {ta.common.clear}
          </a>
        )}
      </form>
      {!jobs ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : jobs.items.length === 0 ? (
        <AdminEmpty title={status ? ta.jobs.noJobStatus : ta.jobs.noJobYet}>
          {status ? (
            <a href="/admin/jobs">{ta.jobs.showEveryJob}</a>
          ) : (
            <>{ta.jobs.fetchHint}</>
          )}
        </AdminEmpty>
      ) : (
        <section className="card admin-card">
          <AdminJobsTable jobs={jobs.items} ta={ta} />
          <AdminPager path="/admin/jobs" query={{ status }} page={jobs.page} pageSize={jobs.pageSize} total={jobs.total} tc={ta.components} />
        </section>
      )}
    </>
  );
}
