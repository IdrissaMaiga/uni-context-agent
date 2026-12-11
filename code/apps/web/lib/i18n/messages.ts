import { en, type Messages } from './en.ts';
import { hu } from './hu.ts';
import type { Locale } from './locale.ts';

// The catalogue of a language and the helpers every page uses with it: dates in the university's
// time zone written the way the language writes them, and the page's own wording of a message the
// server sent. No runtime import beyond the catalogues, so that the browser bundle can take it.

export type { Messages };

const CATALOGUES: Record<Locale, Messages> = { hu, en };

export function messages(locale: Locale): Messages {
  return CATALOGUES[locale];
}

const INTL_LOCALE: Record<Locale, string> = { hu: 'hu-HU', en: 'en-GB' };

// A moment with the day, the month and the time, as the profile and the conversation list show it
export function formatTime(iso: string | null, locale: Locale): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString(INTL_LOCALE[locale], { timeZone: 'Europe/Budapest', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// A moment with the full date, for the conversation list
export function formatDateTime(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleString(INTL_LOCALE[locale], { timeZone: 'Europe/Budapest', dateStyle: 'medium', timeStyle: 'short' });
}

// A message the server wrote in English (a field of a refused form), in the page's language when
// the catalogue knows it, as written otherwise
export function serverText(text: string, t: Messages): string {
  return Object.hasOwn(t.problems.texts, text) ? t.problems.texts[text]! : text;
}

export interface ProblemLike {
  status: number;
  title?: string | undefined;
  detail?: string | undefined;
}

// A refused request as the page shows it: the catalogue's sentence for the problem's title when it
// has one, otherwise the title and detail the server sent, otherwise the status
export function problemText(problem: ProblemLike, t: Messages): string {
  if (problem.title && Object.hasOwn(t.problems.titles, problem.title)) return t.problems.titles[problem.title]!;
  const own = [problem.title, problem.detail && serverText(problem.detail, t)].filter(Boolean).join(': ');
  return own || t.problems.status(problem.status);
}

// The same for a fetch response whose body may be a problem detail
export async function responseProblemText(response: Response, t: Messages): Promise<string> {
  const body = (await response.json().catch(() => null)) as { title?: unknown; detail?: unknown } | null;
  return problemText(
    {
      status: response.status,
      title: typeof body?.title === 'string' ? body.title : undefined,
      detail: typeof body?.detail === 'string' ? body.detail : undefined
    },
    t
  );
}
