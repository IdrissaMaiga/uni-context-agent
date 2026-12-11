import type { NextRequest } from 'next/server';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../../../../lib/auth/cookies.ts';
import { checkCsrf, CSRF_HEADER, requestHost } from '../../../../lib/auth/csrf.ts';
import { forgetSession } from '../../../../lib/auth/end-session.ts';
import { hashPassword, verifyPassword } from '../../../../lib/auth/password.ts';
import { verifyAccessToken } from '../../../../lib/auth/tokens.ts';
import { authConfig } from '../../../../lib/config.ts';
import { db } from '../../../../lib/db.ts';
import { requestLogger } from '../../../../lib/log.ts';
import { requestLimits } from '../../../../lib/request-limits.ts';
import { handlePasswordChange, type PasswordChangeDependencies } from './password-change.ts';

// POST /api/account/password: the password change of the signed-in user (architecture.md,
// Section 9; the handler is password-change.ts)
export const dynamic = 'force-dynamic';

function dependencies(request: NextRequest): PasswordChangeDependencies {
  return {
    claims: async incoming => verifyAccessToken(incoming.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret),
    csrfValid: incoming =>
      checkCsrf({
        cookie: incoming.cookies.get(CSRF_COOKIE)?.value,
        submitted: incoming.headers.get(CSRF_HEADER),
        origin: incoming.headers.get('origin'),
        host: requestHost(incoming.headers)
      }),
    limiter: requestLimits().passwordChange,
    findPasswordHash: async userId => (await db().user.findUnique({ where: { id: userId }, select: { passwordHash: true } }))?.passwordHash ?? null,
    verifyPassword,
    hashPassword,
    setPassword: async (userId, passwordHash, keepSid) =>
      db().$transaction(async tx => {
        const { count } = await tx.user.updateMany({ where: { id: userId }, data: { passwordHash } });
        if (count !== 1) return null;
        const live = await tx.session.findMany({ where: { userId, revokedAt: null, id: { not: keepSid } }, select: { id: true } });
        await tx.session.updateMany({ where: { id: { in: live.map(row => row.id) } }, data: { revokedAt: new Date() } });
        return live.map(row => row.id);
      }),
    forgetSession,
    log: (event, fields) => requestLogger(request, { route: 'account_password' }).info(event, fields)
  };
}

export async function POST(request: NextRequest) {
  return handlePasswordChange(request, dependencies(request));
}
