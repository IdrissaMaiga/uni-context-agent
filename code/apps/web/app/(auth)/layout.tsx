import type { ReactNode } from 'react';
import { Brand } from '../../components/brand.tsx';
import { LanguageSwitch } from '../../components/language-switch.tsx';
import { ThemeSwitch } from '../../components/theme-switch.tsx';
import { serverI18n } from '../../lib/i18n/server.ts';

// The frame of the login and registration pages: the language switch, then one centred card under
// the product name, and a footer whose last line is a small link to the public API page (for
// developers, not students). The card is the main content the skip link names.
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = await serverI18n();
  return (
    <div className="auth-page">
      <header className="auth-top">
        <LanguageSwitch />
        <ThemeSwitch />
      </header>
      <main className="auth-card" id="main" tabIndex={-1}>
        <div className="auth-brand">
          <Brand size="large" />
          <p className="auth-tagline">{t.auth.tagline}</p>
        </div>
        {children}
      </main>
      <footer className="auth-footer">
        <p>{t.auth.footer}</p>
        <p className="auth-footer-link">
          <a href="/developers">{t.auth.footerLink}</a>
        </p>
      </footer>
    </div>
  );
}
