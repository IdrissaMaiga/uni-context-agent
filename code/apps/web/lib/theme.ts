// The colour theme of the interface: light unless the user chooses dark with the switch beside the
// language switch. The choice is kept in a cookie for a year, so that the server renders the page in
// it from the first byte. The system setting of the device is not followed. No runtime import, so
// that the browser bundle can take this file.

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = 'light';
export const THEME_COOKIE = 'rag_theme';
export const THEME_COOKIE_MAX_AGE = 31_536_000;

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function resolveTheme(cookie: string | null | undefined): Theme {
  return isTheme(cookie) ? cookie : DEFAULT_THEME;
}

// The browser colour of each theme (the meta theme-color, the bar of a phone's browser)
export const THEME_COLOUR: Record<Theme, string> = { light: '#f6f7fb', dark: '#0b1020' };

// The cookie as the switch writes it from the browser; Secure on an HTTPS page
export function themeCookie(theme: Theme, secure: boolean): string {
  return `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}
