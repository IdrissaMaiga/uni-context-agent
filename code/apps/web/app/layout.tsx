import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { PRODUCT_NAME } from '../components/brand.tsx';
import { I18nProvider } from '../lib/i18n/context.tsx';
import { serverI18n } from '../lib/i18n/server.ts';
import { resolveTheme, THEME_COLOUR, THEME_COOKIE } from '../lib/theme.ts';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await serverI18n();
  return { title: `${PRODUCT_NAME}: ${t.brand.subtitle}`, description: t.meta.description };
}

// Light unless the theme switch chose dark (lib/theme.ts); the system setting is not followed
async function currentTheme() {
  return resolveTheme((await cookies()).get(THEME_COOKIE)?.value);
}

export async function generateViewport(): Promise<Viewport> {
  return { width: 'device-width', initialScale: 1, themeColor: THEME_COLOUR[await currentTheme()] };
}

// The signed-in pages draw their own frame (components/app-shell.tsx) and the sign-in pages their
// card (app/(auth)/layout.tsx), so the root layout holds only the document: its language, the
// language of every component below it (lib/i18n) and the skip link to the main content, which
// every page marks with the id "main"
export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, t } = await serverI18n();
  const theme = await currentTheme();
  return (
    <html lang={locale} data-theme={theme}>
      <body>
        <a className="skip-link" href="#main">
          {t.common.skipLink}
        </a>
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
