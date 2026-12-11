import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertIcon } from '../../../../components/icons.tsx';
import { ProfileFields, type FieldValues } from '../../../../components/profile-fields.tsx';
import { csrfToken, requireRole } from '../../../../lib/auth/current.ts';
import { CSRF_FIELD } from '../../../../lib/auth/csrf.ts';
import { FORM_STATE_COOKIE, readFormState } from '../../../../lib/auth/form-state.ts';
import { db } from '../../../../lib/db.ts';
import { readAccount } from '../../../../lib/profile/account.ts';
import { VERSION_FIELD } from '../../../../lib/profile/complete.ts';
import { COMPLETION_PATH, needsCompletion } from '../../../../lib/profile/completion.ts';
import { NOT_CHOSEN } from '../../../../lib/profile/fields.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';

type Search = Promise<Record<string, string | string[] | undefined>>;

// The completion page (architecture.md, Section 8.5): a student account without the basic profile
// is sent here before the chat, with the values it already has filled in. Administrators and
// complete accounts go on to the chat.
export default async function CompleteProfilePage({ searchParams }: { searchParams: Search }) {
  const claims = await requireRole('student', COMPLETION_PATH);
  const account = await readAccount(db(), claims.sub);
  if (!account) return redirect('/login');
  const error = (await searchParams).error;
  if (!needsCompletion(account) && error === undefined) return redirect('/chat');

  const { t } = await serverI18n();
  const notices: Record<string, string> = { fields: t.complete.fields, expired: t.auth.expired, stale: t.complete.stale };
  const message = typeof error === 'string' && Object.hasOwn(notices, error) ? notices[error] : undefined;
  const state = error === 'fields' || error === 'stale' ? readFormState((await cookies()).get(FORM_STATE_COOKIE)?.value) : null;
  // A stored null specialisation shows as "Not chosen yet" once the programme is known
  const known: FieldValues = {
    name: account.name ?? '',
    programme: account.programme ?? '',
    specialisation: account.specialisation ?? (account.programme ? NOT_CHOSEN : ''),
    semester: account.semester?.toString() ?? '',
    answerLanguage: account.answerLanguage ?? ''
  };
  const csrf = await csrfToken();

  return (
    <section className="auth-form" aria-labelledby="complete-title">
      <h1 id="complete-title">{t.complete.title}</h1>
      <p className="auth-lead">{t.complete.lead}</p>
      {message && (
        <p className="alert alert-error" role="alert">
          <AlertIcon />
          <span>{message}</span>
        </p>
      )}
      <form method="post" action="/api/profile/complete" className="form">
        <input type="hidden" name={CSRF_FIELD} value={csrf} />
        <input type="hidden" name={VERSION_FIELD} value={account.version ?? 0} />
        <p className="form-account">{t.complete.signedInAs(account.email)}</p>
        <ProfileFields values={state?.values ?? known} errors={state?.errors ?? {}} />
        <button type="submit" className="button button-primary button-block">
          {t.complete.submit}
        </button>
      </form>
      <form method="post" action="/api/auth/logout" className="auth-switch">
        <input type="hidden" name={CSRF_FIELD} value={csrf} />
        {t.complete.notYou}{' '}
        <button type="submit" className="link-button">
          {t.complete.logOut}
        </button>
      </form>
    </section>
  );
}
