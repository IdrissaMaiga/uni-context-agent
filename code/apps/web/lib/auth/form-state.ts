import { z } from 'zod';
import type { AuthConfig } from '../config.ts';
import type { CookieSpec } from './cookies.ts';

// The state of a refused form post (registration, profile completion): the values the browser sent,
// never the password, and the message of each field that failed. The route keeps it for a few
// minutes in an httpOnly cookie scoped to the form's page and sends the browser back with
// `?error=fields`; the page shows the values and the messages only then. A cookie rather than the
// query string, so that no name or e-mail address appears in an address, a log or the history.

export const FORM_STATE_COOKIE = 'rag_form';
const MAX_AGE_SECONDS = 5 * 60;
// Fields that are never kept, whatever form they come from
const NEVER_KEPT = new Set(['password', 'csrf', '_csrf']);

const FormStateSchema = z.object({
  values: z.record(z.string(), z.string().max(400)),
  errors: z.record(z.string(), z.string().max(400))
});
export type FormState = z.infer<typeof FormStateSchema>;

export function keptValues(fields: Record<string, string>, names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.filter(name => !NEVER_KEPT.has(name) && typeof fields[name] === 'string').map(name => [name, fields[name]!.slice(0, 400)]));
}

export function formStateCookie(path: string, state: FormState, config: Pick<AuthConfig, 'secureCookies'>): CookieSpec {
  return {
    name: FORM_STATE_COOKIE,
    value: Buffer.from(JSON.stringify(state)).toString('base64url'),
    options: { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path, maxAge: MAX_AGE_SECONDS }
  };
}

export function clearedFormStateCookie(path: string, config: Pick<AuthConfig, 'secureCookies'>): CookieSpec {
  return { name: FORM_STATE_COOKIE, value: '', options: { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path, maxAge: 0 } };
}

export function readFormState(raw: string | undefined): FormState | null {
  if (!raw) return null;
  try {
    const parsed = FormStateSchema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
