import type { SourceSummary } from '../lib/admin/store.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import type { SourceEntry } from '../lib/sources/catalogue.ts';
import { ActionForm } from './admin-ui.tsx';

// The question asked before a source is deleted: it names the source and what goes with it
export function deleteQuestion(entry: SourceEntry, ta: Messages['admin']): string {
  const d = ta.sourceDelete;
  if (entry.entity === 'website') return d.confirmWebsite(entry.title, entry.childCount);
  if (entry.entity === 'waiting') return d.confirmWaiting(entry.title);
  if (entry.parentTitle) return d.confirmFound(entry.title, entry.parentTitle);
  return d.confirmSource(entry.title);
}

// The deletion of a source (Sections 3.1 and 3.2): never offered for a source the evaluation uses
export function SourceDeleteAction({ entry, csrf, next, ta }: { entry: SourceEntry; csrf: string; next: string; ta: Messages['admin'] }) {
  if (entry.frozen) return null;
  return (
    <ActionForm
      action={`/api/admin/sources/${entry.id}/delete`}
      csrf={csrf}
      next={next}
      label={ta.sourceDelete.label}
      tone="danger"
      fields={{ version: String(entry.version) }}
      confirm={deleteQuestion(entry, ta)}
    />
  );
}

// The actions of a registry entry on a source's page (architecture.md, Sections 3.1 and 5.1): fetch
// now, enable and disable. The frozen snapshot is read-only, and an uploaded file or a pasted text
// has no address to fetch: it gets new versions by upload on its page.

export function SourceActions({ source, csrf, next, ta }: { source: SourceSummary; csrf: string; next: string; detail?: boolean; ta: Messages['admin'] }) {
  if (source.frozen) return <span className="note">{ta.common.readOnly}</span>;
  if (source.kind === 'upload' || source.kind === 'text') return null;
  return (
    <span className="admin-row-actions">
      {source.enabled ? (
        <>
          <ActionForm action={`/api/admin/sources/${source.id}/fetch`} csrf={csrf} next={next} label={ta.sourceDetail.fetchNow} tone="primary" />
          <ActionForm
            action={`/api/admin/sources/${source.id}`}
            csrf={csrf}
            next={next}
            label={ta.sourceDetail.disable}
            tone="danger"
            fields={{ enabled: 'false', version: String(source.version) }}
            confirm={ta.sourceDetail.disableConfirm(source.name)}
          />
        </>
      ) : (
        <ActionForm action={`/api/admin/sources/${source.id}`} csrf={csrf} next={next} label={ta.sourceDetail.enable} fields={{ enabled: 'true', version: String(source.version) }} />
      )}
    </span>
  );
}
