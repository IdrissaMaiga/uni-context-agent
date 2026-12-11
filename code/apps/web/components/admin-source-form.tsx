import { formatInterval } from '../lib/admin/format.ts';
import { DOCUMENT_TYPES, LISTING_FILE_TYPES, type SourceSummary } from '../lib/admin/store.ts';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import type { Messages } from '../lib/i18n/messages.ts';

// The form that adds or edits a source (architecture.md, Sections 3.1, 4.1 and 5.1): its address and
// kind, the schedule, the review policy and the defaults the fetcher gives its documents. The
// address is checked against the fetcher's rules when the form is saved. An edit sends the version
// it was loaded with, so an edit made in the meantime by someone else is not overwritten unseen.
// A new source without a chosen schedule is checked weekly when its documents are regulations,
// curricula or subject sheets, and daily otherwise (Section 5.1).

export function AdminSourceForm({ source, csrf, next, ta }: { source?: SourceSummary; csrf: string; next?: string; ta: Messages['admin'] }) {
  const tf = ta.forms;
  const tc = ta.components;
  const editing = source !== undefined;
  const interval = !editing ? 'default' : source.checkInterval === null ? '' : String(source.checkInterval);
  const baseIntervals: ReadonlyArray<{ value: string; label: string }> = [
    { value: '', label: tf.manualOnly },
    { value: '60', label: tf.everyHour },
    { value: '360', label: tf.every6Hours },
    { value: '1440', label: tf.daily },
    { value: '10080', label: tf.weekly }
  ];
  const known: ReadonlyArray<{ value: string; label: string }> = editing ? baseIntervals : [{ value: 'default', label: tf.byCategory }, ...baseIntervals];
  const intervals = known.some(option => option.value === interval) ? known : [...known, { value: interval, label: tf.every(formatInterval(Number(interval), ta.eventSummaries)) }];
  return (
    <form method="post" action={editing ? `/api/admin/sources/${source.id}` : '/api/admin/sources'} className="admin-form">
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="form" value="source" />
      <input type="hidden" name="next" value={next ?? (editing ? `/admin/sources/${source.id}` : '/admin/sources?add=link')} />
      {editing && <input type="hidden" name="version" value={source.version} />}

      <fieldset className="admin-fieldset">
        <legend>{tf.whereItComesFrom}</legend>
        <label className="field">
          <span className="field-label">{tf.name}</span>
          <input name="name" required maxLength={200} defaultValue={source?.name ?? ''} placeholder={tf.namePlaceholder} />
        </label>
        <label className="field">
          <span className="field-label">{tf.address}</span>
          <input name="location" type="url" required maxLength={2000} defaultValue={source?.location ?? ''} placeholder={tf.addressPlaceholder} />
          <span className="field-hint">{tf.addressHint}</span>
        </label>
        {editing ? (
          <fieldset className="admin-fieldset">
            <legend>{tf.followingLinks}</legend>
            <input type="hidden" name="followShown" value="1" />
            <input type="hidden" name="baseKind" value={source.kind === 'file' ? 'file' : 'page'} />
            <label className="admin-check">
              <input type="checkbox" name="follow" value="true" defaultChecked={source.kind === 'listing'} />
              <span>{tf.followLabel}</span>
            </label>
          </fieldset>
        ) : (
        <label className="field">
          <span className="field-label">{tf.kind}</span>
          <select name="kind" defaultValue="page">
            <option value="page">{tf.kindPage}</option>
            <option value="file">{tf.kindFile}</option>
            <option value="listing">{tf.kindListing}</option>
          </select>
          <span className="field-hint">{tf.kindHint}</span>
        </label>
        )}
        <label className="field">
          <span className="field-label">{tf.includePrefix}</span>
          <input name="includePrefix" maxLength={500} defaultValue={source?.includePrefix ?? ''} placeholder={tf.includePrefixPlaceholder} />
          <span className="field-hint">{tf.includePrefixHint}</span>
        </label>
        <fieldset className="admin-fieldset admin-fieldset-inline">
          <legend>{tf.typesToFollow}</legend>
          <input type="hidden" name="includeTypesShown" value="1" />
          {LISTING_FILE_TYPES.map(type => (
            <label key={type} className="admin-check">
              <input type="checkbox" name="includeTypes" value={type} defaultChecked={source?.includeTypes.includes(type) ?? false} />
              <span>{type === 'html' ? tf.pagesHtml : type.toUpperCase()}</span>
            </label>
          ))}
          <span className="field-hint">{tf.noneTickedHint}</span>
        </fieldset>
      </fieldset>

      <fieldset className="admin-fieldset">
        <legend>{tf.scheduleAndReview}</legend>
        <label className="field">
          <span className="field-label">{tf.check}</span>
          <select name="checkInterval" defaultValue={interval}>
            {intervals.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{tf.newSourcesOfWebsite}</span>
          <select name="reviewPolicy" defaultValue={source?.reviewPolicy ?? 'review'}>
            <option value="review">{tf.waitForReview}</option>
            <option value="auto">{tf.servedAtOnce}</option>
          </select>
        </label>
        <label className="admin-check">
          <input type="checkbox" name="enabled" value="true" defaultChecked={source?.enabled ?? true} />
          <span>{tf.enabledLabel}</span>
        </label>
      </fieldset>

      <fieldset className="admin-fieldset">
        <legend>{tf.defaults}</legend>
        <p className="field-hint">{tf.defaultsHint}</p>
        <label className="field">
          <span className="field-label">{tf.category}</span>
          <select name="defaultDocumentType" defaultValue={source?.defaultDocumentType ?? ''}>
            <option value="">{tc.procedureDefault}</option>
            {DOCUMENT_TYPES.map(type => (
              <option key={type} value={type}>
                {tc.categories[type] ?? type}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{tf.language}</span>
          <select name="defaultLanguage" defaultValue={source?.defaultLanguage ?? ''}>
            <option value="">{tc.detectFromText}</option>
            <option value="hu">{tc.hungarian}</option>
            <option value="en">{tc.english}</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">{tf.programmes}</span>
          <textarea name="defaultProgrammes" rows={2} defaultValue={source?.defaultProgrammes.join('\n') ?? ''} placeholder={tf.programmesPlaceholder} />
        </label>
        <label className="field">
          <span className="field-label">{tf.validityRule}</span>
          <input name="defaultValidity" maxLength={30} defaultValue={source?.defaultValidity ?? ''} placeholder={tf.validityPlaceholder} pattern="(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?" />
          <span className="field-hint">{tf.validityHint}</span>
        </label>
      </fieldset>

      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {editing ? tf.saveChanges : tf.addSourceSubmit}
        </button>
        <a className="button button-quiet" href="/admin/sources">
          {ta.common.cancel}
        </a>
      </div>
    </form>
  );
}
