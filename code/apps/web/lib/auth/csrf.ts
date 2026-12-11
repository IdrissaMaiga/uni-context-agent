import { randomBytes, timingSafeEqual } from 'node:crypto';

// CSRF protection of the mutating routes (architecture.md, Section 9): the token of the CSRF cookie
// must come back in the form field or the request header, and the Origin of the request must be the
// application's own host. The SameSite=Lax cookies are the first line; this is the second.

export const CSRF_FIELD = 'csrf';
export const CSRF_HEADER = 'x-csrf-token';

export function newCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}

export function tokensMatch(cookie: string | undefined, submitted: string | undefined | null): boolean {
  if (!cookie || !submitted) return false;
  const a = Buffer.from(cookie);
  const b = Buffer.from(submitted);
  return a.length === b.length && timingSafeEqual(a, b);
}

// The Origin header against the host the request was addressed to; behind the reverse proxy
// that is X-Forwarded-Host. A request without an Origin header is refused.
export function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export interface CsrfInput {
  cookie: string | undefined;
  submitted: string | undefined | null;
  origin: string | null;
  host: string | null;
}

export function checkCsrf(input: CsrfInput): boolean {
  return sameOrigin(input.origin, input.host) && tokensMatch(input.cookie, input.submitted);
}

export function requestHost(headers: Headers): string | null {
  return headers.get('x-forwarded-host')?.split(',')[0]?.trim() || headers.get('host');
}
