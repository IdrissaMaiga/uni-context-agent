import { DOCUMENT_TYPES } from '../lib/admin/store.ts';
import { uploadLimitLabel } from '../lib/admin/upload.ts';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import type { Messages } from '../lib/i18n/messages.ts';

type AdminT = Messages['admin'];

// The upload forms of the admin area (architecture.md, Sections 3.1, 5.1 and 9): a public file that
// cannot be fetched becomes an upload source with the public address where it is published, and a
// document gets a new version by hand. The server checks the type, the content signature and the
// size; the worker parses the file, and the document is served once it is indexed.

const ACCEPT =
  '.pdf,.docx,.xlsx,.html,.htm,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/html,text/plain,text/markdown';
export const UPLOAD_LIMIT_LABEL = uploadLimitLabel();

export function AdminUploadSourceForm({ csrf, ta }: { csrf: string; ta: AdminT }) {
  const tc = ta.components;
  return (
    <form method="post" action="/api/admin/sources" encType="multipart/form-data" className="admin-form">
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="kind" value="upload" />
      <input type="hidden" name="next" value="/admin/sources?add=upload" />
      <label className="field">
        <span className="field-label">{tc.file}</span>
        <input type="file" name="file" required accept={ACCEPT} />
        <span className="field-hint">{tc.fileHint(UPLOAD_LIMIT_LABEL)}</span>
      </label>
      <label className="field">
        <span className="field-label">{tc.nameOptional}</span>
        <input name="name" maxLength={200} placeholder={tc.namePlaceholder} />
        <span className="field-hint">{tc.nameHint}</span>
      </label>
      <div className="admin-form-row">
        <label className="field">
          <span className="field-label">{tc.titleLabel}</span>
          <input name="title" maxLength={300} placeholder={tc.titlePlaceholder} />
        </label>
        <label className="field">
          <span className="field-label">{ta.forms.category}</span>
          <select name="documentType" defaultValue="">
            <option value="">{tc.procedureDefault}</option>
            {DOCUMENT_TYPES.map(type => (
              <option key={type} value={type}>
                {tc.categories[type] ?? type.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="admin-form-row">
        <label className="field">
          <span className="field-label">{ta.forms.language}</span>
          <select name="language" defaultValue="">
            <option value="">{tc.detectFromText}</option>
            <option value="hu">{tc.hungarian}</option>
            <option value="en">{tc.english}</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">{ta.forms.validityRule}</span>
          <input name="validity" maxLength={30} placeholder={ta.forms.validityPlaceholder} pattern="(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?" />
        </label>
      </div>
      <label className="field">
        <span className="field-label">{ta.forms.programmes}</span>
        <textarea name="programmes" rows={2} placeholder={tc.programmesPlaceholder} />
      </label>
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {tc.uploadAndAdd}
        </button>
      </div>
    </form>
  );
}

export function AdminUploadVersionForm({ documentId, csrf, next, ta }: { documentId: string; csrf: string; next?: string; ta: AdminT }) {
  const tc = ta.components;
  return (
    <form method="post" action={`/api/admin/documents/${documentId}/versions`} encType="multipart/form-data" className="admin-form" data-confirm={tc.uploadVersionConfirm}>
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value={next ?? `/admin/sources/${documentId}`} />
      <label className="field">
        <span className="field-label">{tc.newVersion}</span>
        <input type="file" name="file" required accept={ACCEPT} />
        <span className="field-hint">{tc.newVersionFileHint(UPLOAD_LIMIT_LABEL)}</span>
      </label>
      <div className="admin-form-actions">
        <button type="submit" className="button">
          {tc.uploadVersion}
        </button>
      </div>
    </form>
  );
}
