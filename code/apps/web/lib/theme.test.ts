import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, resolveTheme, themeCookie, THEME_COOKIE } from './theme.ts';

describe('colour theme', () => {
  it('is light without a choice, whatever the device prefers', () => {
    expect(DEFAULT_THEME).toBe('light');
    expect(resolveTheme(undefined)).toBe('light');
    expect(resolveTheme('')).toBe('light');
    expect(resolveTheme('system')).toBe('light');
  });

  it('follows the choice of the switch', () => {
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
  });

  it('keeps the choice in a cookie for a year', () => {
    expect(THEME_COOKIE).toBe('rag_theme');
    expect(themeCookie('dark', true)).toBe('rag_theme=dark; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
    expect(themeCookie('light', false)).toBe('rag_theme=light; Path=/; Max-Age=31536000; SameSite=Lax');
  });
});
