import { cookies } from 'next/headers';
import { AlertIcon } from '../../../components/icons.tsx';
import { ProfileFields } from '../../../components/profile-fields.tsx';
import { csrfToken } from '../../../lib/auth/current.ts';
import { CSRF_FIELD } from '../../../lib/auth/csrf.ts';
import { FORM_STATE_COOKIE, readFormState } from '../../../lib/auth/form-state.ts';
import { serverText } from '../../../lib/i18n/messages.ts';
import { serverI18n } from '../../../lib/i18n/server.ts';

type Search = Promise<Record<string, string | string[] | undefined>>;

// Registration (architecture.md, Sections 8.5 and 9): the e-mail address, the password and the
// basic profile, all required. A refused post comes back here with the values kept, except the
// password, and a message beside each field to correct.
export default async function RegisterPage({ searchParams }: { searchParams: Search }) {
  const error = (await searchParams).error;
  const { t } = await serverI18n();
  const notices: Record<string, string> = { fields: t.register.fields, expired: t.auth.expired, limited: t.auth.limited };
  const message = typeof error === 'string' && Object.hasOwn(notices, error) ? notices[error] : undefined;
  const state = error === 'fields' ? readFormState((await cookies()).get(FORM_STATE_COOKIE)?.value) : null;
  const values = state?.values ?? {};
  const errors = state?.errors ?? {};
  const csrf = await csrfToken();

  return (
    <section className="auth-form" aria-labelledby="register-title">
      <h1 id="register-title">{t.register.title}</h1>
      <p className="auth-lead">{t.register.lead}</p>
      {message && (
        <p className="alert alert-error" role="alert">
          <AlertIcon />
          <span>{message}</span>
        </p>
      )}
      <form method="post" action="/api/auth/register" className="form">
        <input type="hidden" name={CSRF_FIELD} value={csrf} />
        <label className="field">
          <span className="field-label">{t.auth.email}</span>
          <input
            type="email"
            name="email"
            autoComplete="username"
            placeholder={t.auth.emailPlaceholder}
            defaultValue={values.email ?? ''}
            required
            {...(errors.email && { 'aria-invalid': true, 'aria-describedby': 'email-error' })}
          />
          {errors.email && (
            <span className="field-error" id="email-error">
              {serverText(errors.email, t)}
            </span>
          )}
        </label>
        <label className="field">
          <span className="field-label">{t.auth.password}</span>
          <input
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={12}
            required
            aria-describedby={errors.password ? 'password-hint password-error' : 'password-hint'}
            {...(errors.password && { 'aria-invalid': true })}
          />
          <span className="field-hint" id="password-hint">
            {t.register.passwordHint}
          </span>
          {errors.password && (
            <span className="field-error" id="password-error">
              {serverText(errors.password, t)}
            </span>
          )}
        </label>
        <p className="form-divider">{t.register.aboutYou}</p>
        <ProfileFields values={values} errors={errors} />
        <button type="submit" className="button button-primary button-block">
          {t.register.submit}
        </button>
      </form>
      <p className="auth-note">{t.register.note}</p>
      <p className="auth-switch">
        {t.register.already} <a href="/login">{t.register.logIn}</a>
      </p>
    </section>
  );
}
