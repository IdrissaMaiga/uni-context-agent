import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Brand, PRODUCT_NAME } from '../components/brand.tsx';
import { LanguageSwitch } from '../components/language-switch.tsx';
import { ThemeSwitch } from '../components/theme-switch.tsx';
import { serverI18n } from '../lib/i18n/server.ts';

// The answer to a page that does not exist (audit round 2, D26): a 404 in the flat style of the
// sign-in card, for a visitor signed in or not, instead of a redirect to the login. The page is
// rendered per request, so that its scripts carry the nonce of the Content-Security-Policy. The
// text follows the page language (lib/i18n), with the switch above the card.

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await serverI18n();
  return { title: `${t.notFound.title}: ${PRODUCT_NAME}` };
}

export default async function NotFound() {
  await connection();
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
        </div>
        <div className="auth-form">
          <p className="not-found-code" aria-hidden="true">
            404
          </p>
          <h1>{t.notFound.title}</h1>
          <p className="auth-lead">{t.notFound.text}</p>
          <p>
            <a className="button button-primary button-block" href="/chat">
              {t.notFound.back}
            </a>
          </p>
          <p className="auth-switch">
            <a href="/login">{t.notFound.signIn}</a> · <a href="/developers">{t.auth.footerLink}</a>
          </p>
        </div>
      </main>
    </div>
  );
}
