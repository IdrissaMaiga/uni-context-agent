import type { NextRequest } from 'next/server';
import { authConfig } from '../../../../lib/config.ts';
import { CSRF_FAILED, problem, seeOther, setCookies } from '../../../../lib/http.ts';
import { registerStudent, StudentRegistrationInput } from '../../../../lib/auth/accounts.ts';
import { clearedFormStateCookie, formStateCookie, keptValues } from '../../../../lib/auth/form-state.ts';
import { forgetSession } from '../../../../lib/auth/end-session.ts';
import { accounts, csrfValid, readFields, startBrowserSession } from '../../../../lib/auth/server.ts';
import { requestLogger } from '../../../../lib/log.ts';
import { clientIp, limitedForm, requestLimits } from '../../../../lib/request-limits.ts';
import { fieldErrors, PROFILE_FIELDS } from '../../../../lib/profile/fields.ts';

const FORM_PATH = '/register';
const KEPT = ['email', ...PROFILE_FIELDS];

// POST /api/auth/register: creates a student account with its basic profile and logs it in. A form
// that fails validation goes back to the page with the values kept (never the password) and the
// message of each field; a script posting JSON gets a problem detail naming the fields.
export async function POST(request: NextRequest) {
  const config = authConfig();
  const fields = await readFields(request);
  const json = (request.headers.get('content-type') ?? '').includes('application/json');
  if (!csrfValid(request, fields)) {
    // A browser's form post goes back to its form with a notice and a fresh token; a script gets the problem
    if (!json) return seeOther('/register?error=expired');
    return problem(403, 'Forbidden', CSRF_FAILED);
  }
  // Registrations are limited per client address (Section 9)
  const logger = requestLogger(request, { route: 'auth_register' });
  const limit = requestLimits().register.check(clientIp(request.headers));
  if (!limit.allowed) {
    logger.warn('register_limited');
    return limitedForm(limit, '/register', json);
  }

  const back = (errors: Record<string, string>) =>
    json
      ? problem(400, 'Bad request', `Check these fields: ${Object.keys(errors).join(', ')}.`)
      : setCookies(seeOther(`${FORM_PATH}?error=fields`), [formStateCookie(FORM_PATH, { values: keptValues(fields, KEPT), errors }, config)]);

  const input = StudentRegistrationInput.safeParse(fields);
  if (!input.success) return back(fieldErrors(input.error));

  const outcome = await registerStudent(accounts(), input.data, config.registrationDomains);
  // An address already registered gets the same answer as an invalid one, so that the form
  // does not tell which addresses have accounts
  if (outcome.kind === 'exists') return back({ email: 'This e-mail address cannot be registered. Check it, or log in if you already have an account.' });
  if (outcome.kind === 'domain') return back({ email: 'This e-mail address cannot be registered here. Please try another address.' });

  const { cookies, endedSid } = await startBrowserSession(request, outcome.user, config);
  if (endedSid) await forgetSession(endedSid);
  logger.info('registered', { userId: outcome.user.id });
  return setCookies(seeOther('/chat'), [...cookies, clearedFormStateCookie(FORM_PATH, config)]);
}
