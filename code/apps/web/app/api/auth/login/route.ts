import type { NextRequest } from 'next/server';
import { authConfig } from '../../../../lib/config.ts';
import { CSRF_FAILED, problem, seeOther, setCookies } from '../../../../lib/http.ts';
import { authenticate, LoginInput } from '../../../../lib/auth/accounts.ts';
import { safeNext } from '../../../../lib/auth/guard.ts';
import { forgetSession } from '../../../../lib/auth/end-session.ts';
import { ensureKeptSessionLink } from '../../../../lib/profile/server.ts';
import { accounts, csrfValid, readFields, startBrowserSession } from '../../../../lib/auth/server.ts';
import { requestLogger } from '../../../../lib/log.ts';
import { clientIp, limitedForm, requestLimits } from '../../../../lib/request-limits.ts';

// POST /api/auth/login: the login form posts here; success starts a session and returns to `next`
export async function POST(request: NextRequest) {
  const config = authConfig();
  const logger = requestLogger(request, { route: 'auth_login' });
  const fields = await readFields(request);
  if (!csrfValid(request, fields)) {
    // A browser's form post goes back to its form with a notice and a fresh token; a script gets the problem
    if (!(request.headers.get('content-type') ?? '').includes('application/json')) return seeOther('/login?error=expired');
    return problem(403, 'Forbidden', CSRF_FAILED);
  }
  // Attempts are limited per client address (Section 9), before the password is checked
  const json = (request.headers.get('content-type') ?? '').includes('application/json');
  const limit = requestLimits().login.check(clientIp(request.headers));
  if (!limit.allowed) {
    logger.warn('login_limited', { scope: 'address' });
    return limitedForm(limit, '/login', json);
  }

  const next = safeNext(fields.next);
  const refused = () => seeOther(`/login?error=credentials&next=${encodeURIComponent(next)}`);
  const input = LoginInput.safeParse(fields);
  if (!input.success) return refused();

  // Failed attempts are limited per account as well, so that guesses spread over many addresses
  // still meet a limit; only a refused password counts
  const account = `account:${input.data.email.trim().toLowerCase()}`;
  // With the cost of one attempt: a peek without a cost never reaches the limit, since a refused
  // check is not counted
  const accountLimit = requestLimits().loginAccount.peek(account, 1);
  if (!accountLimit.allowed) {
    logger.warn('login_limited', { scope: 'account' });
    return limitedForm(accountLimit, '/login', json);
  }

  const user = await authenticate(accounts(), input.data);
  if (!user) {
    requestLimits().loginAccount.check(account);
    logger.info('login_refused');
    return refused();
  }

  const { cookies, endedSid, sid } = await startBrowserSession(request, user, config);
  if (endedSid) await forgetSession(endedSid);
  // The kept Neptun link of the account is made for the new session in the background (Section 8.2)
  void ensureKeptSessionLink({ sub: user.id, sid });
  logger.info('login', { userId: user.id, role: user.role });
  return setCookies(seeOther(next), cookies);
}
