import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { currentClaims } from '../auth/current.ts';
import { db } from '../db.ts';
import { resolveLocale, LOCALE_COOKIE, type Locale } from './locale.ts';
import { messages, type Messages } from './messages.ts';

// The language of the page on the server: the cookie of the switch, else the answer language of a
// signed-in student's profile, else the browser's Accept-Language. One resolution per request: the
// root layout and the page share it. A database that cannot be reached only loses the profile step.

async function profileLanguage(): Promise<string | null> {
  const claims = await currentClaims();
  if (!claims || claims.role !== 'student') return null;
  try {
    const row = await db().studentProfile.findUnique({ where: { userId: claims.sub }, select: { answerLanguage: true } });
    return row?.answerLanguage ?? null;
  } catch {
    return null;
  }
}

export const getLocale = cache(async (): Promise<Locale> => {
  const jar = await cookies();
  const cookie = jar.get(LOCALE_COOKIE)?.value;
  if (cookie === 'hu' || cookie === 'en') return cookie;
  const acceptLanguage = (await headers()).get('accept-language');
  return resolveLocale({ cookie, profileLanguage: await profileLanguage(), acceptLanguage });
});

export async function serverI18n(): Promise<{ locale: Locale; t: Messages }> {
  const locale = await getLocale();
  return { locale, t: messages(locale) };
}
