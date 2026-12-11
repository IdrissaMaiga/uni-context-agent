'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { useI18n } from '../lib/i18n/context.tsx';
import { LOCALES, localeCookie, type Locale } from '../lib/i18n/locale.ts';

// The language switch of the interface (architecture.md, Section 3.1), in the sidebar and on the
// sign-in pages. Each language is named in itself, so that a reader of the other language finds
// it. The choice goes into a cookie for a year; the page is rendered again on the server in the new
// language while the state of the page (an open conversation) stays.

const NAMES: Record<Locale, string> = { hu: 'Magyar', en: 'English' };

export function LanguageSwitch({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function choose(next: Locale) {
    if (next === locale) return;
    document.cookie = localeCookie(next, window.location.protocol === 'https:');
    document.documentElement.lang = next;
    startTransition(() => router.refresh());
  }

  return (
    <div className={`language-switch language-switch-${tone}`} role="group" aria-label={t.language.label} aria-busy={pending || undefined}>
      {LOCALES.map(option => (
        <button key={option} type="button" lang={option} aria-pressed={option === locale} onClick={() => choose(option)} disabled={pending}>
          {NAMES[option]}
        </button>
      ))}
    </div>
  );
}
