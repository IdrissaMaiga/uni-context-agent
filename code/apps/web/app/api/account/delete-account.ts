import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { AccessClaims } from '../../../lib/auth/tokens.ts';
import { CSRF_FAILED, DATABASE_UNAVAILABLE, problem, SESSION_REQUIRED } from '../../../lib/http.ts';
import { BodyTooLargeError, readLimitedJson, tooLarge } from '../../../lib/request-limits.ts';
import { createRateLimiter, rateLimitHeaders, type RateLimiter } from '../../../lib/rate-limit.ts';

// DELETE /api/account (architecture.md, Section 4.4, "deleted with the account"): a student deletes
// the own account after confirming the password. Every session of the account first loses what the
// process holds under it, as at logout (the Neptun link, the session's facts, the texts of personal
// answers); then the User row goes, and the database removes with it, by its cascades, the sessions,
// the profile settings, the module links, the conversations with their messages and the feedback.
// An administrator account is created on the server (scripts/create-user.ts) and removed by
// another administrator under Accounts in the admin area (lib/admin/users.ts), so the route
// refuses it. Password attempts are limited per account. The wiring is injected, so that the
// handler is tested without a database.

export const ADMINISTRATOR_NOT_HERE = 'An administrator account is not deleted here: another administrator removes it under Accounts in the admin area.';

export const DeleteAccountSchema = z.strictObject({ password: z.string().min(1).max(256) });

export const ACCOUNT_DELETION_WINDOWS = [{ name: 'hour', limit: 10, windowSeconds: 3_600 }] as const;

export interface AccountRecord {
  role: 'student' | 'administrator';
  passwordHash: string;
}

export interface DeleteAccountDependencies {
  claims(request: NextRequest): Promise<AccessClaims | null>;
  csrfValid(request: NextRequest): boolean;
  limiter: RateLimiter;
  findAccount(userId: string): Promise<AccountRecord | null>;
  verifyPassword(hash: string, password: string): Promise<boolean>;
  // The ids of every session row of the account, revoked or not
  sessionIds(userId: string): Promise<string[]>;
  // What logout drops for one session id
  forgetSession(sid: string): Promise<void>;
  // True when the student's row existed and is gone
  deleteAccount(userId: string): Promise<boolean>;
  log?(event: string): void;
}

export const PASSWORD_NOT_ACCEPTED = 'Password not accepted';

export async function handleDeleteAccount(request: NextRequest, deps: DeleteAccountDependencies): Promise<Response> {
  const claims = await deps.claims(request);
  if (!claims) return problem(401, 'Unauthorised', SESSION_REQUIRED);
  if (!deps.csrfValid(request)) return problem(403, 'Forbidden', CSRF_FAILED);
  if (claims.role !== 'student') return problem(403, 'Forbidden', ADMINISTRATOR_NOT_HERE);

  let body: unknown;
  try {
    body = await readLimitedJson(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return tooLarge(error);
    body = null;
  }
  const parsed = DeleteAccountSchema.safeParse(body);
  if (!parsed.success) return problem(400, 'Bad request', 'The body must hold password, the password of the account, and nothing else.');

  const decision = deps.limiter.check(claims.sub);
  if (!decision.allowed) {
    const response = problem(429, 'Too many requests', 'Too many attempts for this account. Wait a little and try again.');
    for (const [name, value] of Object.entries(rateLimitHeaders(decision))) response.headers.set(name, value);
    return response;
  }

  try {
    const account = await deps.findAccount(claims.sub);
    if (!account) return problem(401, 'Unauthorised', 'The account no longer exists.');
    if (account.role !== 'student') return problem(403, 'Forbidden', ADMINISTRATOR_NOT_HERE);
    if (!(await deps.verifyPassword(account.passwordHash, parsed.data.password))) {
      return problem(403, PASSWORD_NOT_ACCEPTED, 'The password is not correct. The account was not deleted.');
    }

    // The process state first: the profile module reads the session row to name the account
    for (const sid of new Set([claims.sid, ...(await deps.sessionIds(claims.sub))])) await deps.forgetSession(sid);
    if (!(await deps.deleteAccount(claims.sub))) return problem(401, 'Unauthorised', 'The account no longer exists.');
  } catch {
    return problem(503, 'Service unavailable', DATABASE_UNAVAILABLE);
  }
  deps.log?.('account_deleted');
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

export function accountDeletionLimiter(now?: () => number): RateLimiter {
  return createRateLimiter({ windows: ACCOUNT_DELETION_WINDOWS, ...(now && { now }) });
}
