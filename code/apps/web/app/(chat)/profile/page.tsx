import { AccountNav } from '../../../components/account-nav.tsx';
import { AppShell } from '../../../components/app-shell.tsx';
import { Badge } from '../../../components/badge.tsx';
import { UserIcon } from '../../../components/icons.tsx';
import { ProfileClient } from '../../../components/profile-client.tsx';
import { ProfilePassword } from '../../../components/profile-password.tsx';
import { csrfToken, requireRole } from '../../../lib/auth/current.ts';
import { requireCompleteAccount } from '../../../lib/profile/account.ts';
import { serverI18n } from '../../../lib/i18n/server.ts';
import './profile.css';

// The profile page (architecture.md, Sections 3.1 and 8.5). A student sees the account with the
// name, the settings, the password, and Neptun with its consent screen and the Neptun data in use;
// the parts run in the browser against the /api/profile routes. A student whose basic profile is
// incomplete goes to the completion page first. An administrator sees only the account and the
// password: the settings, the programme filter and Neptun belong to student accounts. A student can
// delete the account at the foot of the page (Section 4.4); an administrator account is removed by
// another administrator under Accounts.
export default async function ProfilePage() {
  const claims = await requireRole('any', '/profile');
  const account = await requireCompleteAccount(claims);
  const csrf = await csrfToken();
  const student = claims.role === 'student';
  const { t } = await serverI18n();
  return (
    <AppShell nav={<AccountNav role={claims.role} csrf={csrf} current="profile" account={account} />}>
      <div className="page profile">
        <header className="page-header">
          <div>
            <h1>{t.profile.title}</h1>
            <p className="page-lead">
              {student ? t.profile.leadStudent : t.profile.leadAdmin}
            </p>
          </div>
        </header>
        {student ? (
          <ProfileClient csrf={csrf} email={account.email} />
        ) : (
          <div className="profile-admin-cards">
            <section className="card profile-admin-card" aria-labelledby="profile-account-title">
              <header className="card-header">
                <span className="card-icon" aria-hidden="true">
                  <UserIcon />
                </span>
                <div>
                  <h2 id="profile-account-title">{t.profile.account}</h2>
                  <p className="card-lead">{t.profile.adminAccountLead}</p>
                </div>
              </header>
              <dl className="account-facts">
                <div>
                  <dt>{t.profile.name}</dt>
                  <dd>{account.name?.trim() || t.profile.notGiven}</dd>
                </div>
                <div>
                  <dt>{t.profile.email}</dt>
                  <dd>{account.email}</dd>
                </div>
                <div>
                  <dt>{t.profile.role}</dt>
                  <dd>
                    <Badge tone="accent">{t.nav.roles.administrator}</Badge>
                  </dd>
                </div>
              </dl>
              <p className="note">{t.deletion.adminNote}</p>
            </section>
            <div className="profile-admin-card">
              <ProfilePassword csrf={csrf} />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
