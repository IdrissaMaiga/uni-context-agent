import type { AdminStore, ConfigurationSummary, EventSummary, JobSummary, SourceSummary } from './store.ts';
import { FAILING_AFTER } from '../sources/catalogue.ts';

// What the overview of the admin pages renders (architecture.md, Section 3.1), read in one go from
// the store: the figures, the active configuration, and the latest jobs and changes

export const OVERVIEW_LIMIT = 5;

export interface OverviewFigures {
  sources: number;
  enabledSources: number;
  failingSources: number;
  activeDocuments: number;
  pendingReview: number;
  missingDocuments: number;
  openJobs: number;
  failedJobs: number;
}

export interface AdminOverview {
  configuration: ConfigurationSummary | null;
  sources: SourceSummary[];
  figures: OverviewFigures;
  jobs: JobSummary[];
  events: EventSummary[];
}

export function overviewFigures(sources: SourceSummary[], jobCounts: { queued: number; running: number; failed: number }): OverviewFigures {
  const sum = (pick: (source: SourceSummary) => number) => sources.reduce((total, source) => total + pick(source), 0);
  return {
    sources: sources.length,
    enabledSources: sources.filter(source => source.enabled).length,
    failingSources: sources.filter(source => source.consecutiveFailures >= FAILING_AFTER).length,
    activeDocuments: sum(source => source.documents.active),
    pendingReview: sum(source => source.documents.pending_review),
    missingDocuments: sum(source => source.documents.missing),
    openJobs: jobCounts.queued + jobCounts.running,
    failedJobs: jobCounts.failed
  };
}

export async function loadOverview(store: AdminStore): Promise<AdminOverview> {
  const one = { page: 1, pageSize: 1 };
  const [configuration, sources, jobs, events, queued, running, failed] = await Promise.all([
    store.activeConfiguration(),
    store.listSources(),
    store.listJobs({}, { page: 1, pageSize: OVERVIEW_LIMIT }),
    store.listEvents({}, { page: 1, pageSize: OVERVIEW_LIMIT }),
    store.listJobs({ status: 'queued' }, one),
    store.listJobs({ status: 'running' }, one),
    store.listJobs({ status: 'failed' }, one)
  ]);
  return {
    configuration,
    sources,
    figures: overviewFigures(sources, { queued: queued.total, running: running.total, failed: failed.total }),
    jobs: jobs.items,
    events: events.items
  };
}
