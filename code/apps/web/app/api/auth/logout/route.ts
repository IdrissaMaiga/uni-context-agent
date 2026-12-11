import type { NextRequest } from 'next/server';
import { authConfig } from '../../../../lib/config.ts';
import { CSRF_FAILED, problem, seeOther, setCookies } from '../../../../lib/http.ts';
import { clearedSessionCookies, REFRESH_COOKIE } from '../../../../lib/auth/cookies.ts';
import { forgetSession } from '../../../../lib/auth/end-session.ts';
import { csrfValid, readFields, sessions } from '../../../../lib/auth/server.ts';
import { requestLogger } from '../../../../lib/log.ts';

// POST /api/auth/logout: revokes the session, so its refresh token no longer rotates, clears the
// cookies, and drops what the process holds under the session id (lib/auth/end-session.ts).
export async function POST(request: NextRequest) {
  const config = authConfig();
  const fields = await readFields(request);
  if (!csrfValid(request, fields)) return problem(403, 'Forbidden', CSRF_FAILED);

  const sid = await sessions(config).end(request.cookies.get(REFRESH_COOKIE)?.value);
  if (sid) {
    await forgetSession(sid);
    requestLogger(request, { route: 'auth_logout' }).info('logout');
  }
  return setCookies(seeOther('/login'), clearedSessionCookies(config));
}
