import type { ReactNode } from 'react';
import { fieldLabel } from '../lib/admin/format.ts';
import { DOCUMENT_TYPES, METADATA_FIELDS, type DocumentSummary, type MetadataField } from '../lib/admin/store.ts';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import { Badge } from './badge.tsx';

// The metadata form of a document (architecture.md, Sections 3.1, 4.1 and 5.1): a field changed
// here is locked, so the fetcher keeps it as edited when it derives the others from a new version;
// a locked field can be returned to derivation. Saving queues a re-index of the document, because
// the search index carries its own copy of the filter fields (Section 5.6).

function Field({ document, field, label, editedByHand, returnLabel, children }: { document: DocumentSummary; field: MetadataField; label: string; editedByHand: string; returnLabel: string; children: ReactNode }) {
  const locked = document.lockedFields.includes(field);
  return (
    <div className="field">
      <div className="admin-field-head">
        <label className="field-label" htmlFor={`document-${field}`}>
          {label}
        </label>
        {locked && (
          <span className="admin-lock">
            <Badge tone="accent">{editedByHand}</Badge>
            <label className="admin-check admin-check-small">
              <input type="checkbox" name="unlock" value={field} />
              <span>{returnLabel}</span>
            </label>
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

export function AdminDocumentForm({ document, csrf, ta }: { document: DocumentSummary; csrf: string; ta: Messages['admin'] }) {
  const tf = ta.forms;
  const tc = ta.components;
  const locked = METADATA_FIELDS.filter(field => document.lockedFields.includes(field));
  return (
    <form method="post" action={`/api/admin/documents/${document.id}`} className="admin-form">
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value={`/admin/sources/${document.id}`} />
      <input type="hidden" name="version" value={document.metadataVersion} />
      <p className="field-hint">
        {locked.length > 0 ? tf.lockedHint(locked.map(f => fieldLabel(f, ta.formatLabels)).join(', ')) : tf.noLockHint} {tf.lockSuffix}
      </p>
      <Field document={document} field="title" label={tf.title} editedByHand={tf.editedByHand} returnLabel={tf.returnToDerivation}>
        <input id="document-title" name="title" required maxLength={300} defaultValue={document.title} />
      </Field>
      <div className="admin-form-row">
        <Field document={document} field="documentType" label={tf.category} editedByHand={tf.editedByHand} returnLabel={tf.returnToDerivation}>
          <select id="document-documentType" name="documentType" defaultValue={document.documentType}>
            {DOCUMENT_TYPES.map(type => (
              <option key={type} value={type}>
                {tc.categories[type] ?? type}
              </option>
            ))}
          </select>
        </Field>
        <Field document={document} field="language" label={tf.language} editedByHand={tf.editedByHand} returnLabel={tf.returnToDerivation}>
          <select id="document-language" name="language" defaultValue={document.language}>
            <option value="hu">{tc.hungarian}</option>
            <option value="en">{tc.english}</option>
          </select>
        </Field>
      </div>
      <Field document={document} field="programmes" label={tf.programmes} editedByHand={tf.editedByHand} returnLabel={tf.returnToDerivation}>
        <textarea id="document-programmes" name="programmes" rows={2} defaultValue={document.programmes.join('\n')} placeholder={tf.programmesHint} />
      </Field>
      <div className="admin-form-row">
        <Field document={document} field="validFrom" label={tf.validFrom} editedByHand={tf.editedByHand} returnLabel={tf.returnToDerivation}>
          <input id="document-validFrom" type="date" name="validFrom" defaultValue={document.validFrom ?? ''} />
        </Field>
        <Field document={document} field="validTo" label={tf.validTo} editedByHand={tf.editedByHand} returnLabel={tf.returnToDerivation}>
          <input id="document-validTo" type="date" name="validTo" defaultValue={document.validTo ?? ''} />
        </Field>
      </div>
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {tf.saveMetadata}
        </button>
        <a className="button button-quiet" href={`/admin/sources/${document.id}`}>
          {ta.common.cancel}
        </a>
      </div>
    </form>
  );
}
