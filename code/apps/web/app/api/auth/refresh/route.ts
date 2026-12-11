import { NextResponse, type NextRequest } from 'next/server';
import { authConfig } from '../../../../lib/config.ts';
import { CSRF_FAILED, problem, seeOther, setCookies } from '../../../../lib/http.ts';
import { clearedSessionCookies, REFRESH_COOKIE } from '../../../../lib/auth/cookies.ts';
import { safeNext } from '../../../../lib/auth/guard.ts';
import { csrfValid, readFields, sessionCookies, sessions } from '../../../../lib/auth/server.ts';
import { requestLogger, type Logger } from '../../../../lib/log.ts';
import { refreshOrNotFound } from '../../../../lib/sources/own-file.ts';

// A replayed refresh token ends its session; the line names the session, never the token
function noteReuse(logger: Logger, kind: string) {
  if (kind === 'reused') logger.warn('refresh_token_reused');
}

// Rotation of the session (Section 9). GET serves page navigation: the proxy sends a page whose
// access token has expired here, and a rotated session returns to the page. The address of an own
// file sends its requests without a valid access token here in the not-found mode
// (`otherwise=not-found`, lib/sources/own-file.ts): a session that cannot be renewed gets the 404 of
// the address instead of the login page. POST serves scripts, with the CSRF check, and answers in JSON.

const notFound = () => new NextResponse('No source has this address.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export async function GET(request: NextRequest) {
  const config = authConfig();
  const next = safeNext(request.nextUrl.searchParams.get('next'));
  const outcome = await sessions(config).refresh(request.cookies.get(REFRESH_COOKIE)?.value);
  noteReuse(requestLogger(request, { route: 'auth_refresh' }), outcome.kind);
  const login = `/login?next=${encodeURIComponent(next)}`;
  const quiet = refreshOrNotFound(request.nextUrl.searchParams.get('otherwise'), next);

  switch (outcome.kind) {
    case 'rotated':
      return setCookies(seeOther(next), await sessionCookies(outcome.session, config));
    // Another request has just rotated the token; the login page goes on to `next` when the
    // browser already holds that request's access cookie, so this cannot loop
    case 'stale':
      return seeOther(login);
    case 'invalid':
    case 'reused':
      return setCookies(quiet ? notFound() : seeOther(login), clearedSessionCookies(config));
  }
}

export async function POST(request: NextRequest) {
  const config = authConfig();
  const fields = await readFields(request);
  if (!csrfValid(request, fields)) return problem(403, 'Forbidden', CSRF_FAILED);

  const outcome = await sessions(config).refresh(request.cookies.get(REFRESH_COOKIE)?.value);
  noteReuse(requestLogger(request, { route: 'auth_refresh' }), outcome.kind);
  if (outcome.kind === 'rotated') {
    const response = NextResponse.json({ expiresAt: outcome.session.expiresAt.toISOString() }, { headers: { 'cache-control': 'no-store' } });
    return setCookies(response, await sessionCookies(outcome.session, config));
  }
  if (outcome.kind === 'stale') return problem(409, 'Conflict', 'The session was refreshed by another request.');
  return setCookies(problem(401, 'Unauthorised', 'The session has ended.'), clearedSessionCookies(config));
}
