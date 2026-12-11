import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { NewPassword } from '../../../../lib/auth/accounts.ts';
import type { AccessClaims } from '../../../../lib/auth/tokens.ts';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../../../../lib/http.ts';
import { rateLimitHeaders, type RateLimiter } from '../../../../lib/rate-limit.ts';
import { BodyTooLargeError, readLimitedJson, tooLarge } from '../../../../lib/request-limits.ts';

// POST /api/account/password (architecture.md, Sections 3.2 and 9): the signed-in user, student or
// administrator, changes the own password on the profile page. The current password confirms it,
// and the new one follows the rule of registration (12 to 256 characters). On success every other
// session of the account ends, and what the process holds under each of them goes as at logout; the
// session that made the change stays signed in with the tokens it has, since its refresh token was
// never in the hands of whoever knew the old password unless the browser itself was. Refused current
// passwords are limited per account like failed logins: only a refusal counts. The wiring is
// injected, so that the handler is tested without a database.

export const PasswordChangeSchema = z
  .strictObject({
    currentPassword: z.string().min(1).max(256),
    newPassword: NewPassword,
    confirmPassword: z.string().max(256)
  })
  .refine(body => body.newPassword === body.confirmPassword, { message: 'The two new passwords differ.', path: ['confirmPassword'] });

export interface PasswordChangeDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest): boolean;
  limiter: RateLimiter;
  findPasswordHash(userId: string): Promise<string | null>;
  verifyPassword(hash: string, password: string): Promise<boolean>;
  hashPassword(password: string): Promise<string>;
  // Sets the hash and revokes every live session of the account but `keepSid`, in one transaction;
  // the ids of the sessions it ended, null when the account no longer exists
  setPassword(userId: string, hash: string, keepSid: string): Promise<string[] | null>;
  // What logout drops for one session id
  forgetSession(sid: string): Promise<void>;
  log?(event: string, fields?: Record<string, unknown>): void;
}

export const CURRENT_PASSWORD_REFUSED = 'Current password not accepted';
export const PASSWORDS_DIFFER = 'The two new passwords differ.';

export async function handlePasswordChange(request: NextRequest, deps: PasswordChangeDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  if (!deps.csrfValid(request)) return problem(403, 'Forbidden', CSRF_FAILED);

  let body: unknown;
  try {
    body = await readLimitedJson(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return tooLarge(error);
    throw error;
  }
  const parsed = PasswordChangeSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const detail = issue?.path[0] === 'newPassword' || issue?.path[0] === 'confirmPassword' ? issue.message : 'The body must hold currentPassword, newPassword and confirmPassword, and nothing else.';
    return problem(400, 'Bad request', detail);
  }

  const key = `account:${claims.sub}`;
  // Whether one more refusal would still be admitted: at the limit, the next attempt is refused
  const limit = deps.limiter.peek(key, 1);
  if (!limit.allowed) {
    const response = problem(429, 'Too many requests', 'Too many wrong passwords for this account. Wait a little and try again.');
    for (const [name, value] of Object.entries(rateLimitHeaders(limit))) response.headers.set(name, value);
    return response;
  }

  let ended: string[];
  try {
    const hash = await deps.findPasswordHash(claims.sub);
    if (hash === null) return problem(401, 'Unauthorised', 'The account no longer exists.');
    if (!(await deps.verifyPassword(hash, parsed.data.currentPassword))) {
      deps.limiter.check(key);
      deps.log?.('password_change_refused');
      return problem(403, CURRENT_PASSWORD_REFUSED, 'The current password is not correct. The password was not changed.');
    }
    const result = await deps.setPassword(claims.sub, await deps.hashPassword(parsed.data.newPassword), claims.sid);
    if (result === null) return problem(401, 'Unauthorised', 'The account no longer exists.');
    ended = result;
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
  for (const sid of ended) await deps.forgetSession(sid).catch(() => undefined);
  deps.log?.('password_changed', { userId: claims.sub, sessionsEnded: ended.length });
  return NextResponse.json({ sessionsEnded: ended.length }, { headers: { 'cache-control': 'no-store' } });
}
