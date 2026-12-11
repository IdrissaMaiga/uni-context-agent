import type { SourceGuide } from '@rag/shared';
import { formatTime, shortHash } from '../lib/admin/format.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import type { SourceEntry } from '../lib/sources/catalogue.ts';
import { ActionForm } from './admin-ui.tsx';
import { Badge } from './badge.tsx';
import { BookIcon } from './icons.tsx';

// The parts of a source's own page (architecture.md, Section 3.1): the source guide, the versions,
// and whether the public API may serve it

export function AdminSourceGuide({ guide, entry, ta }: { guide: SourceGuide | null; entry: SourceEntry; ta: Messages['admin'] }) {
  const sd = ta.sourceDetail;
  return (
    <section className="card admin-card source-guide" aria-labelledby="source-guide-title">
      <header className="admin-card-head">
        <h2 id="source-guide-title">
          <BookIcon size={18} /> {sd.guideTitle}
        </h2>
        {guide && <Badge tone="info">{guide.language === 'hu' ? sd.guideHungarian : sd.guideEnglish}</Badge>}
      </header>
      {guide ? (
        <div className="source-guide-body">
          <p lang={guide.language}>{guide.summary}</p>
          <ul className="source-topics" aria-label={sd.guideKeyTopics} lang={guide.language}>
            {guide.topics.map(topic => (
              <li key={topic}>{topic}</li>
            ))}
          </ul>
          {guide.summaryEn && (
            <details className="admin-details">
              <summary>{sd.guideInEnglish}</summary>
              <p lang="en">{guide.summaryEn}</p>
              <ul className="source-topics" aria-label={sd.guideKeyTopicsEn} lang="en">
                {guide.topicsEn.map(topic => (
                  <li key={topic}>{topic}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <p className="note">
          {entry.entity !== 'document'
            ? sd.guideNoneWebsite
            : entry.served
              ? sd.guideNoneServed
              : sd.guideNoneNotServed}
        </p>
      )}
    </section>
  );
}

export interface VersionRow {
  id: string;
  version: number;
  contentHash: string;
  mimeType: string;
  pageCount: number | null;
  ocrPages: number[];
  parseStatus: string;
  fetchedAt: Date;
  supersededAt: Date | null;
  uploaded: boolean;
}

export function AdminVersions({ versions, currentVersionId, ta }: { versions: VersionRow[]; currentVersionId: string | null; ta: Messages['admin'] }) {
  const sd = ta.sourceDetail;
  if (versions.length === 0) return <p className="note">{sd.noVersion}</p>;
  return (
    <ul className="admin-list source-versions">
      {versions.map(version => (
        <li key={version.id}>
          <span>
            <Badge tone={version.id === currentVersionId ? 'success' : version.parseStatus === 'failed' ? 'danger' : 'neutral'}>
              v{version.version} {version.id === currentVersionId ? sd.vServed : version.parseStatus === 'failed' ? sd.vParseFailed : version.supersededAt ? sd.vSuperseded : version.parseStatus === 'pending' ? sd.vWaitsParse : sd.vNotServed}
            </Badge>
          </span>
          <span className="admin-list-main">
            {version.uploaded ? sd.vUploaded : sd.vFetched} {formatTime(version.fetchedAt)}
            <span className="cell-sub">
              <code title={version.contentHash}>{shortHash(version.contentHash)}</code>
              {version.pageCount !== null && `, ${sd.pageCount(version.pageCount)}`}
              {version.ocrPages.length > 0 && `, ${sd.vOcrPages(version.ocrPages.length)}`}
              {`, ${version.mimeType.split(';')[0]}`}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AdminVisibility({ entry, version, csrf, next, ta }: { entry: SourceEntry; version: number; csrf: string; next: string; ta: Messages['admin'] }) {
  const sd = ta.sourceDetail;
  return (
    <div className="source-visibility">
      <p className="field-hint">
        {entry.isPublic ? sd.visPublic : sd.visInternal}
      </p>
      <ActionForm
        action={`/api/admin/documents/${entry.id}/visibility`}
        csrf={csrf}
        next={next}
        label={entry.isPublic ? sd.makeInternal : sd.makePublic}
        fields={{ isPublic: entry.isPublic ? 'false' : 'true', version: String(version) }}
        confirm={entry.isPublic ? sd.confirmInternal : sd.confirmPublic}
      />
    </div>
  );
}
