import { NextResponse } from 'next/server';
import type { CookieSpec } from './auth/cookies.ts';

export const SESSION_REQUIRED = 'A valid session is required.';
export const CSRF_FAILED = 'The CSRF check failed. Reload the page and try again.';
export const DATABASE_UNAVAILABLE = 'The database could not be reached. Please try again later.';

// Errors of the API routes as RFC 9457 problem details (architecture.md, Section 3.2)
export function problem(status: number, title: string, detail?: string): NextResponse {
  return NextResponse.json(
    { type: 'about:blank', title, status, ...(detail && { detail }) },
    { status, headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' } }
  );
}

// A redirect to a path of the application. The Location header carries the path itself, which the
// browser resolves against the address it used: an absolute URL built from the request would name
// the address the server listens on (0.0.0.0:3000 inside the container), not the one the browser
// sees through the tunnel or the reverse proxy. Only a same-site path is accepted.
export function redirectTo(path: string, status: 303 | 307): NextResponse {
  // One leading "/" followed by neither "/" nor a backslash, and no control or white-space
  // character, which browsers drop before they read the address (audit round 2, D1)
  if (!/^\/(?![/\\])/u.test(path) || /[\p{Cc}\p{Cf}\s]/u.test(path)) throw new Error('a redirect names a path of the application');
  return new NextResponse(null, { status, headers: { location: path } });
}

// 303 See Other after a form post, so that the browser follows with a GET
export function seeOther(path: string): NextResponse {
  return redirectTo(path, 303);
}

export function setCookies(response: NextResponse, specs: readonly CookieSpec[]): NextResponse {
  for (const { name, value, options } of specs) response.cookies.set(name, value, options);
  return response;
}
