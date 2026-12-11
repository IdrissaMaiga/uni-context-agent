'use client';

import { useI18n } from '../lib/i18n/context.tsx';
import { serverText } from '../lib/i18n/messages.ts';
import { MAX_SEMESTER, NOT_CHOSEN, type ProfileField } from '../lib/profile/field-constants.ts';

// The basic profile fields of the registration form and the completion page (architecture.md,
// Section 8.5): the full name, the programme, the specialisation, the current semester and the
// answer language. The programme, the specialisation and the semester are plain text and number
// fields without any suggestion list (student's decisions, Mon 19 October 2026); the server matches
// the typed programme to a known one, and any other text is accepted. The specialisation may stay
// empty ("not chosen yet"). The semester is a number field, the preferred language two radio
// buttons with a line on what it does (answers follow the language of the question; this one is
// used when that cannot be told, and as the interface language). The form posts
// natively; this component shows the message of a field the server refused, in the page language.

export type FieldValues = Partial<Record<ProfileField, string>>;

interface Props {
  values?: FieldValues;
  errors?: Partial<Record<string, string>>;
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  const { t } = useI18n();
  if (!message) return null;
  return (
    <span className="field-error" id={id}>
      {serverText(message, t)}
    </span>
  );
}

export function ProfileFields({ values = {}, errors = {} }: Props) {
  const { t } = useI18n();
  const specialisationValue = values.specialisation === NOT_CHOSEN ? '' : (values.specialisation ?? '');

  // The attributes that tie a control to its hint and its message, so that a screen reader reads them
  const described = (field: ProfileField, hint?: string) => {
    const ids = [hint, errors[field] ? `${field}-error` : undefined].filter(Boolean).join(' ');
    return { ...(ids && { 'aria-describedby': ids }), ...(errors[field] && { 'aria-invalid': true as const }) };
  };

  return (
    <>
      <label className="field">
        <span className="field-label">{t.fields.name}</span>
        <input name="name" autoComplete="name" maxLength={200} defaultValue={values.name ?? ''} required {...described('name')} />
        <FieldError id="name-error" message={errors.name} />
      </label>
      <label className="field">
        <span className="field-label">{t.fields.programme}</span>
        <input
          name="programme"
          autoComplete="off"
          minLength={2}
          maxLength={120}
          required
          placeholder={t.fields.programmePlaceholder}
          defaultValue={values.programme ?? ''}
          {...described('programme', 'programme-hint')}
        />
        <span className="field-hint" id="programme-hint">
          {t.fields.programmeHint}
        </span>
        <FieldError id="programme-error" message={errors.programme} />
      </label>
      <label className="field">
        <span className="field-label">{t.fields.specialisationOptional}</span>
        <input
          name="specialisation"
          autoComplete="off"
          maxLength={120}
          placeholder={t.fields.specialisationPlaceholder}
          defaultValue={specialisationValue}
          {...described('specialisation', 'specialisation-hint')}
        />
        <span className="field-hint" id="specialisation-hint">
          {t.fields.specialisationHint}
        </span>
        <FieldError id="specialisation-error" message={errors.specialisation} />
      </label>
      <div className="field-grid">
        <label className="field">
          <span className="field-label">{t.fields.semester}</span>
          <input
            name="semester"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_SEMESTER}
            step={1}
            required
            defaultValue={values.semester ?? ''}
            {...described('semester')}
          />
          <FieldError id="semester-error" message={errors.semester} />
        </label>
        <fieldset className="field field-choice" {...described('answerLanguage', 'answerLanguage-hint')}>
          <legend className="field-label">{t.fields.answerLanguage}</legend>
          <span className="choice-row">
            <label className="choice">
              <input type="radio" name="answerLanguage" value="hu" required defaultChecked={values.answerLanguage === 'hu'} />
              {t.fields.hungarian}
            </label>
            <label className="choice">
              <input type="radio" name="answerLanguage" value="en" defaultChecked={values.answerLanguage === 'en'} />
              {t.fields.english}
            </label>
          </span>
          <span className="field-hint" id="answerLanguage-hint">
            {t.fields.answerLanguageHint}
          </span>
          <FieldError id="answerLanguage-error" message={errors.answerLanguage} />
        </fieldset>
      </div>
    </>
  );
}
