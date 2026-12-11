'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n/context.tsx';
import { DEFAULT_THEME, isTheme, themeCookie, THEMES, THEME_COLOUR, type Theme } from '../lib/theme.ts';

// The theme switch, beside the language switch and drawn like it. The page is light unless the user
// chooses dark here; the choice goes into a cookie for a year and applies at once, without a reload,
// by the data-theme attribute of the document that the colour tokens of globals.css follow.

export function ThemeSwitch({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    if (isTheme(current)) setTheme(current);
  }, []);

  function choose(next: Theme) {
    if (next === theme) return;
    document.cookie = themeCookie(next, window.location.protocol === 'https:');
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOUR[next]);
    setTheme(next);
  }

  return (
    <div className={`language-switch language-switch-${tone} theme-switch`} role="group" aria-label={t.theme.label}>
      {THEMES.map(option => (
        <button key={option} type="button" aria-pressed={option === theme} onClick={() => choose(option)}>
          {t.theme[option]}
        </button>
      ))}
    </div>
  );
}
