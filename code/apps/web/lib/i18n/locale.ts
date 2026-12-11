// The language of the interface (architecture.md, Section 3.1): Hungarian or English, chosen by the
// user with the switch in the sidebar and on the sign-in pages and kept in a cookie. Without the
// cookie a signed-in student sees the answer language of the profile, and anyone else the first
// supported language the browser asks for. The answer language itself is unchanged by the switch:
// an answer follows the language of its question. No runtime import, so that the browser bundle
// can take this file.

export const LOCALES = ['hu', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'rag_lang';
// One year: the choice outlives every session
export const LOCALE_COOKIE_MAX_AGE = 31_536_000;

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

// The first supported language of an Accept-Language header, by quality and then by order
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranges = header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map(param => /^\s*q\s*=\s*([0-9.]+)\s*$/iu.exec(param)?.[1]).find(Boolean);
      return { language: tag.trim().toLowerCase().split('-')[0] ?? '', quality: q === undefined ? 1 : Number(q), index };
    })
    .filter(range => range.quality > 0 && !Number.isNaN(range.quality))
    .sort((x, y) => y.quality - x.quality || x.index - y.index);
  return ranges.map(range => range.language).find(isLocale) ?? null;
}

export interface LocaleInputs {
  cookie?: string | null | undefined;
  // The answer language of a signed-in student's profile
  profileLanguage?: string | null | undefined;
  acceptLanguage?: string | null | undefined;
}

export function resolveLocale(inputs: LocaleInputs): Locale {
  if (isLocale(inputs.cookie)) return inputs.cookie;
  if (isLocale(inputs.profileLanguage)) return inputs.profileLanguage;
  return localeFromAcceptLanguage(inputs.acceptLanguage) ?? DEFAULT_LOCALE;
}

// The cookie as the switch writes it from the browser; Secure on an HTTPS page
export function localeCookie(locale: Locale, secure: boolean): string {
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}
