import type { Messages } from '../lib/i18n/messages.ts';
import type { DocumentSummary } from '../lib/admin/store.ts';
import { ActionForm } from './admin-ui.tsx';
import type { Tone } from './badge.tsx';

type AdminT = Messages['admin'];

// The review, re-index and retry actions of a single source (architecture.md, Sections 3.1 and 4.1):
// approve or exclude one under review, retry a failed parse, re-index it. A source of the frozen
// snapshot is read-only and shows no action.

export const DOCUMENT_TONES: Record<string, Tone> = { active: 'success', pending_review: 'warning', excluded: 'neutral', missing: 'danger' };

export function DocumentActions({ document, csrf, next, edit = true, ta }: { document: DocumentSummary; csrf: string; next: string; edit?: boolean; ta: AdminT }) {
  if (document.frozen) {
    return (
      <span className="admin-row-actions">
        {edit && (
          <a className="button button-small" href={`/admin/sources/${document.id}`}>
            {ta.common.view}
          </a>
        )}
        <span className="note">{ta.common.readOnly}</span>
      </span>
    );
  }
  return (
    <span className="admin-row-actions">
      {edit && (
        <a className="button button-small" href={`/admin/sources/${document.id}`}>
          {ta.common.edit}
        </a>
      )}
      {document.status === 'pending_review' && <ActionForm action={`/api/admin/documents/${document.id}/approve`} csrf={csrf} next={next} label={ta.sourceDetail.approve} tone="primary" />}
      {document.status === 'excluded' && <ActionForm action={`/api/admin/documents/${document.id}/approve`} csrf={csrf} next={next} label={ta.sourceDetail.serveAgain} />}
      {document.status !== 'excluded' && (
        <ActionForm
          action={`/api/admin/documents/${document.id}/exclude`}
          csrf={csrf}
          next={next}
          label={ta.sourceDetail.exclude}
          tone="danger"
          confirm={ta.sourceDetail.excludeConfirm(document.title)}
        />
      )}
      {document.newestVersion && document.newestVersion.parseStatus !== 'pending' && (
        <ActionForm
          action={`/api/admin/documents/${document.id}/retry`}
          csrf={csrf}
          next={next}
          label={document.newestVersion.parseStatus === 'failed' ? ta.sourceDetail.retryParse : ta.sourceDetail.retry}
          {...(document.newestVersion.parseStatus === 'failed' && { tone: 'primary' as const })}
          confirm={ta.sourceDetail.retryConfirm(document.newestVersion.number, document.title)}
        />
      )}
      {document.version && (document.status === 'active' || document.status === 'missing') && (
        <ActionForm action={`/api/admin/documents/${document.id}/reindex`} csrf={csrf} next={next} label={ta.sourceDetail.reindex} confirm={ta.sourceDetail.reindexConfirm(document.title)} />
      )}
    </span>
  );
}
