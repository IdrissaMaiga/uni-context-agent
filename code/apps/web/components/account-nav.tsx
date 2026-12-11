'use client';

import type { ReactNode } from 'react';
import type { Role } from '../lib/auth/roles.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import { ChatIcon, CodeIcon, LogOutIcon, ShieldIcon, UserIcon } from './icons.tsx';
import { LanguageSwitch } from './language-switch.tsx';
import { ThemeSwitch } from './theme-switch.tsx';

// The account area at the foot of the sidebar: who is signed in (the name, or the e-mail address
// of an account without one, and the role), the language and theme switches, then the chat, the profile, the
// admin page and the public API page for an administrator (students have no use for the API page),
// and the logout form with its CSRF field

export type Place = 'chat' | 'profile' | 'admin';

// The form field of the CSRF token (CSRF_FIELD of lib/auth/csrf.ts, which the browser does not load)
const CSRF_FIELD = 'csrf';

export interface AccountIdentity {
  name: string | null;
  email: string;
}

export function AccountNav({ role, csrf, current, account }: { role: Role; csrf: string; current: Place; account?: AccountIdentity | undefined }) {
  const { t } = useI18n();
  const link = (place: Place, href: string, label: string, icon: ReactNode) => (
    <a href={href} className="nav-link" aria-current={current === place ? 'page' : undefined}>
      {icon}
      <span>{label}</span>
    </a>
  );
  return (
    <nav className="account-nav" aria-label={t.nav.label}>
      {account && (
        <div className="account-who">
          <span className="account-name">{account.name?.trim() || account.email}</span>
          <span className="account-meta">
            {t.nav.roles[role]}
            {account.name?.trim() ? ` · ${account.email}` : ''}
          </span>
        </div>
      )}
      <div className="account-switches">
        <LanguageSwitch tone="dark" />
        <ThemeSwitch tone="dark" />
      </div>
      {link('chat', '/chat', t.nav.chat, <ChatIcon />)}
      {link('profile', '/profile', t.nav.profile, <UserIcon />)}
      {role === 'administrator' && link('admin', '/admin', t.nav.admin, <ShieldIcon />)}
      {role === 'administrator' && (
        <a href="/developers" className="nav-link">
          <CodeIcon />
          <span>{t.nav.publicApi}</span>
        </a>
      )}
      <form method="post" action="/api/auth/logout" className="inline">
        <input type="hidden" name={CSRF_FIELD} value={csrf} />
        <button type="submit" className="nav-link">
          <LogOutIcon />
          <span>{t.nav.logOut}</span>
        </button>
      </form>
    </nav>
  );
}
