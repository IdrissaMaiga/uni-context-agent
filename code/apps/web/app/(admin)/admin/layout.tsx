import type { ReactNode } from 'react';
import { AccountNav } from '../../../components/account-nav.tsx';
import { AdminForms } from '../../../components/admin-forms.tsx';
import { AdminTabs } from '../../../components/admin-tabs.tsx';
import { AppShell } from '../../../components/app-shell.tsx';
import { csrfToken, requireRole } from '../../../lib/auth/current.ts';
import { db } from '../../../lib/db.ts';
import { serverI18n } from '../../../lib/i18n/server.ts';
import { readAccount } from '../../../lib/profile/account.ts';
import './admin.css';
import './sources.css';

// The frame of the admin area (architecture.md, Sections 3.1 and 9): the role is checked again on
// the server for every admin page, beside the proxy; the views are separate pages under one set of
// tabs, and every form inside posts through the session-aware AdminForms
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const claims = await requireRole('administrator', '/admin');
  const csrf = await csrfToken();
  const { locale } = await serverI18n();
  // The account area names who is signed in and the role; without the database it shows the links only
  const account = await readAccount(db(), claims.sub).catch(() => null);
  return (
    <AppShell nav={<AccountNav role={claims.role} csrf={csrf} current="admin" account={account ?? undefined} />}>
      <div className="page admin" lang={locale}>
        <AdminTabs />
        <AdminForms>{children}</AdminForms>
      </div>
    </AppShell>
  );
}
