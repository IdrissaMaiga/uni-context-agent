'use client';

import { Brand } from '../components/brand.tsx';
import { LanguageSwitch } from '../components/language-switch.tsx';
import { ThemeSwitch } from '../components/theme-switch.tsx';
import { useI18n } from '../lib/i18n/context.tsx';

// The page shown when a route fails while rendering (the error boundary of the App Router): the
// flat style of the sign-in card, in the page language, with a retry that renders the route
// again. Nothing of the error is shown; the server log holds it.
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  return (
    <div className="auth-page">
      <header className="auth-top">
        <LanguageSwitch />
        <ThemeSwitch />
      </header>
      <main className="auth-card" id="main" tabIndex={-1}>
        <div className="auth-brand">
          <Brand size="large" />
        </div>
        <div className="auth-form">
          <h1>{t.errorPage.title}</h1>
          <p className="auth-lead">{t.errorPage.text}</p>
          <p>
            <button type="button" className="button button-primary button-block" onClick={reset}>
              {t.errorPage.retry}
            </button>
          </p>
          <p className="auth-switch">
            <a href="/chat">{t.notFound.back}</a> · <a href="/login">{t.notFound.signIn}</a>
          </p>
        </div>
      </main>
    </div>
  );
}
