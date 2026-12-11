import { redirect } from 'next/navigation';
import { AlertIcon, CheckIcon } from '../../../components/icons.tsx';
import { currentClaims, csrfToken } from '../../../lib/auth/current.ts';
import { CSRF_FIELD } from '../../../lib/auth/csrf.ts';
import { safeNext } from '../../../lib/auth/guard.ts';
import { serverI18n } from '../../../lib/i18n/server.ts';

type Search = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function LoginPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const next = safeNext(first(params.next));
  // Already logged in (for example after a concurrent refresh): go on
  if (await currentClaims()) redirect(next);
  const csrf = await csrfToken();
  const { t } = await serverI18n();
  const errors: Record<string, string> = { credentials: t.login.credentials, expired: t.auth.expired, limited: t.auth.limited };
  const code = first(params.error);
  const message = code !== undefined && Object.hasOwn(errors, code) ? errors[code] : undefined;
  // After DELETE /api/account the profile page comes here
  const deleted = first(params.deleted) === '1';

  return (
    <section className="auth-form" aria-labelledby="login-title">
      <h1 id="login-title">{t.login.title}</h1>
      <p className="auth-lead">{t.login.lead}</p>
      {deleted && (
        <p className="alert alert-success" role="status">
          <CheckIcon />
          <span>{t.login.deleted}</span>
        </p>
      )}
      {message && (
        <p className="alert alert-error" role="alert">
          <AlertIcon />
          <span>{message}</span>
        </p>
      )}
      <form method="post" action="/api/auth/login" className="form">
        <input type="hidden" name={CSRF_FIELD} value={csrf} />
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span className="field-label">{t.auth.email}</span>
          <input type="email" name="email" autoComplete="username" placeholder={t.auth.emailPlaceholder} required />
        </label>
        <label className="field">
          <span className="field-label">{t.auth.password}</span>
          <input type="password" name="password" autoComplete="current-password" required />
        </label>
        <button type="submit" className="button button-primary button-block">
          {t.login.submit}
        </button>
      </form>
      <p className="auth-switch">
        {t.login.noAccount} <a href="/register">{t.login.register}</a>
      </p>
    </section>
  );
}
