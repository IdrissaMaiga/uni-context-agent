'use client';

import { useId, useState, type FormEvent } from 'react';
import { useI18n } from '../lib/i18n/context.tsx';
import { api, type ProblemDetail } from '../lib/profile/client.ts';
import { MAX_SEMESTER } from '../lib/profile/field-constants.ts';
import { ORIGIN_FIELDS, type OriginField } from '../lib/profile/settings.ts';
import type { OfferedValuesView, SettingsView } from '../lib/profile/views.ts';

// My settings (architecture.md, Section 8.5): the programme, the specialisation, the current
// semester and the preferred language. The origin of each value (typed or from Neptun) is kept on
// the server and not shown. The programme and
// the specialisation are typed (student's decision, Mon 19 October 2026), as plain text fields
// without any suggestion list; under the programme the page says whether it matched one the
// assistant has sources for. The semester is a number field and the answer language two radio buttons. Only
// the fields the student changed are sent, so their origin becomes manual and the others keep
// theirs. "Fill from Neptun" shows the values the linked module offers and applies the ones the
// student confirms; a value Neptun does not give cannot be ticked, so that it never wipes a
// setting. Without a link the button is disabled, with the reason beside it.

interface Props {
  csrf: string;
  settings: SettingsView;
  etag: string;
  neptunLinked: boolean;
  onSaved(view: SettingsView, etag: string, message: string): void;
  onFailed(problem: ProblemDetail): Promise<void> | void;
}

export function ProfileSettings({ csrf, settings, etag, neptunLinked, onSaved, onFailed }: Props) {
  const { t } = useI18n();
  const fieldLabels: Record<OriginField, string> = { programme: t.fields.programme, specialisation: t.fields.specialisation, semester: t.fields.semester };
  const [form, setForm] = useState({
    programme: settings.programme.value ?? '',
    specialisation: settings.specialisation.value ?? '',
    semester: settings.semester.value?.toString() ?? '',
    answerLanguage: settings.answerLanguage,
    personalisation: settings.personalisation
  });
  const [busy, setBusy] = useState(false);
  const [offered, setOffered] = useState<OfferedValuesView | null>(null);
  const [chosen, setChosen] = useState<Record<OriginField, boolean>>({ programme: true, specialisation: true, semester: true });

  const etagOf = (view: SettingsView, header: string | null) => header ?? `"${view.version}"`;

  async function save(event: FormEvent) {
    event.preventDefault();
    const programme = form.programme.replace(/\s+/gu, ' ').trim() || null;
    const specialisation = form.specialisation.replace(/\s+/gu, ' ').trim() || null;
    const semester = form.semester.trim() === '' ? null : Number(form.semester);
    const body: Record<string, unknown> = {};
    if (programme !== settings.programme.value) body.programme = programme;
    if (specialisation !== settings.specialisation.value) body.specialisation = specialisation;
    if (semester !== settings.semester.value) body.semester = semester;
    if (form.answerLanguage !== settings.answerLanguage) body.answerLanguage = form.answerLanguage;
    if (form.personalisation !== settings.personalisation) body.personalisation = form.personalisation;
    if (Object.keys(body).length === 0) {
      onSaved(settings, etag, t.profile.nothingChanged);
      return;
    }
    setBusy(true);
    const result = await api<SettingsView>('/api/profile', { method: 'PATCH', body, csrf, ifMatch: etag });
    setBusy(false);
    if (result.ok) onSaved(result.body, etagOf(result.body, result.etag), t.profile.settingsSaved);
    else await onFailed(result.problem);
  }

  async function showOffered() {
    setBusy(true);
    const result = await api<OfferedValuesView>('/api/profile/neptun-values');
    setBusy(false);
    if (result.ok) {
      setOffered(result.body);
      // A value Neptun does not give is not offered: its box is unticked and cannot be ticked
      setChosen({ programme: result.body.programme !== null, specialisation: result.body.specialisation !== null, semester: result.body.semester !== null });
    } else await onFailed(result.problem);
  }

  async function applyOffered() {
    const fields = ORIGIN_FIELDS.filter(field => chosen[field] && offered?.[field] !== null);
    if (fields.length === 0) return;
    setBusy(true);
    const result = await api<SettingsView>('/api/profile/neptun-values', { method: 'POST', body: { fields }, csrf, ifMatch: etag });
    setBusy(false);
    setOffered(null);
    if (result.ok) onSaved(result.body, etagOf(result.body, result.etag), t.profile.neptunApplied);
    else await onFailed(result.problem);
  }

  const languageName = useId();
  // Whether the stored programme matched a known one; shown while the field holds the stored text
  const unchanged = form.programme.trim() === (settings.programme.value ?? '');
  const match = settings.programme.value ? (settings.programme.matched ? t.profile.programmeMatched(settings.programme.matched) : t.profile.programmeUnmatched) : null;

  return (
    <div>
      <form className="form profile-settings" onSubmit={save}>
        <div className="field-grid">
          <label className="field field-wide">
            <span className="field-label">
              {t.fields.programme}
            </span>
            <input
              name="programme"
              autoComplete="off"
              minLength={2}
              maxLength={120}
              required
              placeholder={t.fields.programmePlaceholder}
              value={form.programme}
              onChange={event => setForm({ ...form, programme: event.target.value })}
              disabled={busy}
              aria-describedby="settings-programme-match"
            />
            <span className={settings.programme.matched ? 'field-hint' : 'field-hint hint-warning'} id="settings-programme-match">
              {unchanged && match ? match : t.fields.programmeHint}
            </span>
          </label>
          <label className="field field-wide">
            <span className="field-label">
              {t.fields.specialisationOptional}
            </span>
            <input
              name="specialisation"
              autoComplete="off"
              maxLength={120}
              placeholder={t.fields.specialisationPlaceholder}
              value={form.specialisation}
              onChange={event => setForm({ ...form, specialisation: event.target.value })}
              disabled={busy}
            />
          </label>
          <label className="field">
            <span className="field-label">
              {t.fields.semester}
            </span>
            <input
              name="semester"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_SEMESTER}
              step={1}
              required
              value={form.semester}
              onChange={event => setForm({ ...form, semester: event.target.value })}
              disabled={busy}
            />
          </label>
          <fieldset className="field field-choice" aria-describedby="settings-language-hint">
            <legend className="field-label">{t.fields.answerLanguage}</legend>
            <span className="choice-row">
              {(['hu', 'en'] as const).map(language => (
                <label key={language} className="choice">
                  <input
                    type="radio"
                    name={languageName}
                    value={language}
                    checked={form.answerLanguage === language}
                    onChange={() => setForm({ ...form, answerLanguage: language })}
                    disabled={busy}
                  />
                  {language === 'hu' ? t.fields.hungarian : t.fields.english}
                </label>
              ))}
            </span>
            <span className="field-hint" id="settings-language-hint">
              {t.fields.answerLanguageHint}
            </span>
          </fieldset>
        </div>
        <label className="profile-check switch-row">
          <input name="personalisation" type="checkbox" checked={form.personalisation} onChange={event => setForm({ ...form, personalisation: event.target.checked })} disabled={busy} />
          {t.profile.personalise}
        </label>
        <div className="profile-actions">
          <button type="submit" className="button button-primary" disabled={busy}>
            {t.profile.save}
          </button>
          <button type="button" className="button" onClick={showOffered} disabled={busy || !neptunLinked} aria-describedby={neptunLinked ? undefined : 'settings-neptun-first'}>
            {t.profile.fillFromNeptun}
          </button>
          {!neptunLinked && (
            <span className="field-hint" id="settings-neptun-first">
              {t.profile.linkNeptunFirst}
            </span>
          )}
        </div>
      </form>

      {offered && (
        <div className="profile-offered" role="group" aria-label={t.profile.offeredDialog}>
          <p>{t.profile.offeredIntro}</p>
          {ORIGIN_FIELDS.map(field => (
            <label key={field} className="profile-check">
              <input
                type="checkbox"
                checked={chosen[field] && offered[field] !== null}
                disabled={offered[field] === null}
                onChange={event => setChosen({ ...chosen, [field]: event.target.checked })}
              />
              {fieldLabels[field]}: {offered[field] === null ? t.profile.none : String(offered[field])}
            </label>
          ))}
          {offered.currentTerm && <p className="note">{t.profile.currentTerm(offered.currentTerm)}</p>}
          <div className="profile-actions">
            <button type="button" className="button button-primary" onClick={applyOffered} disabled={busy || !ORIGIN_FIELDS.some(field => chosen[field] && offered[field] !== null)}>
              {t.profile.applyTicked}
            </button>
            <button type="button" className="button" onClick={() => setOffered(null)} disabled={busy}>
              {t.common.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
