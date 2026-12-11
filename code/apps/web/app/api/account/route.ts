import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, CSRF_COOKIE, clearedSessionCookies } from '../../../lib/auth/cookies.ts';
import { checkCsrf, CSRF_HEADER, requestHost } from '../../../lib/auth/csrf.ts';
import { forgetSession } from '../../../lib/auth/end-session.ts';
import { verifyPassword } from '../../../lib/auth/password.ts';
import { verifyAccessToken } from '../../../lib/auth/tokens.ts';
import { authConfig } from '../../../lib/config.ts';
import { db } from '../../../lib/db.ts';
import { setCookies } from '../../../lib/http.ts';
import { requestLogger } from '../../../lib/log.ts';
import { accountDeletionLimiter, handleDeleteAccount, type DeleteAccountDependencies } from './delete-account.ts';

// DELETE /api/account: the deletion of the student's own account (architecture.md, Section 4.4;
// the handler is delete-account.ts). A deletion that succeeds clears the session cookies.
export const dynamic = 'force-dynamic';

const holder = globalThis as typeof globalThis & { ragAccountDeletionLimiter?: ReturnType<typeof accountDeletionLimiter> };

function dependencies(request: NextRequest): DeleteAccountDependencies {
  holder.ragAccountDeletionLimiter ??= accountDeletionLimiter();
  return {
    claims: async incoming => verifyAccessToken(incoming.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret),
    csrfValid: incoming =>
      checkCsrf({
        cookie: incoming.cookies.get(CSRF_COOKIE)?.value,
        submitted: incoming.headers.get(CSRF_HEADER),
        origin: incoming.headers.get('origin'),
        host: requestHost(incoming.headers)
      }),
    limiter: holder.ragAccountDeletionLimiter,
    findAccount: userId => db().user.findUnique({ where: { id: userId }, select: { role: true, passwordHash: true } }),
    verifyPassword,
    sessionIds: async userId => (await db().session.findMany({ where: { userId }, select: { id: true } })).map(row => row.id),
    forgetSession,
    deleteAccount: async userId => (await db().user.deleteMany({ where: { id: userId, role: 'student' } })).count === 1,
    log: event => requestLogger(request, { route: 'account_delete' }).info(event)
  };
}

export async function DELETE(request: NextRequest) {
  const response = await handleDeleteAccount(request, dependencies(request));
  if (response.status !== 204) return response;
  return setCookies(new NextResponse(null, { status: 204, headers: { 'cache-control': 'no-store' } }), clearedSessionCookies(authConfig()));
}
