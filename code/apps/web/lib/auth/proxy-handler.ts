import { NextResponse, type NextRequest } from 'next/server';
import type { AuthConfig } from '../config.ts';
import { problem, SESSION_REQUIRED } from '../http.ts';
import { createLogger, newRequestId, REQUEST_ID_HEADER } from '../log.ts';
import { clientIp } from '../rate-limit.ts';
import { bodySizeRefusal, proxyLimit } from '../request-limits.ts';
import { ACCESS_COOKIE, CSRF_COOKIE, csrfCookie } from './cookies.ts';
import { newCsrfToken } from './csrf.ts';
import { decide, isApi } from './guard.ts';
import { verifyAccessToken } from './tokens.ts';

// The request proxy of Next.js 16 (proxy.ts, Section 9). It gives every request an id, verifies
// the access token, applies the route decision of guard.ts, refuses a body above the cap of its
// path, applies the per-account limit of mutating requests, gives every browser a CSRF token and
// sets the Content-Security-Policy of the pages. It never reads the database: a page whose access
// token has expired is sent to the refresh route, which rotates the session and comes back.

export const CSP_HEADER = 'content-security-policy';
export const NONCE_HEADER = 'x-nonce';

// The policy of the HTML pages (audit round 2, D26). Next.js renders its own inline scripts, so
// scripts run only with the nonce of the request ('strict-dynamic' lets them load the bundles);
// Next.js reads the nonce from this header of the request and puts it on its script tags. Styles
// come from the app's own CSS files, with 'unsafe-inline' for the style attributes React writes,
// since a nonce cannot cover an attribute. Development needs 'unsafe-eval' for React's error
// overlay. Everything else is the site's own origin, and no page may be framed.
export function contentSecurityPolicy(nonce: string, options: { development: boolean; secure: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${options.development ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(options.secure ? ['upgrade-insecure-requests'] : [])
  ].join('; ');
}

export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()';

export function newNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64');
}

// A path no page answers: a browser refused a page is shown the not-found page through it (with a
// 404), instead of the problem detail an API client gets
export const FORBIDDEN_PAGE_PATH = '/_forbidden';

const wantsHtml = (request: NextRequest) => (request.headers.get('accept') ?? '').includes('text/html');

export async function guardRequest(request: NextRequest, config: AuthConfig): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const requestId = newRequestId();
  const logger = createLogger({ requestId, fields: { path: pathname, method: request.method } });

  // A first visit gets its CSRF token here, and the page rendered for this same request sees it
  let csrf: string | undefined;
  if (!request.cookies.get(CSRF_COOKIE)?.value) {
    csrf = newCsrfToken();
    request.cookies.set(CSRF_COOKIE, csrf);
  }

  const claims = await verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, config.secret);
  const decision = decide(pathname, claims);
  const page = !isApi(pathname);

  // The route sees the request id, and a page its nonce in the policy Next.js reads
  const forwardedHeaders = (forPage: boolean) => {
    const headers = new Headers(request.headers);
    headers.set(REQUEST_ID_HEADER, requestId);
    let policy: string | undefined;
    if (forPage) {
      const nonce = newNonce();
      policy = contentSecurityPolicy(nonce, { development: process.env.NODE_ENV === 'development', secure: config.secureCookies });
      headers.set(NONCE_HEADER, nonce);
      headers.set(CSP_HEADER, policy);
    } else {
      headers.delete(NONCE_HEADER);
      headers.delete(CSP_HEADER);
    }
    return { headers, policy };
  };
  const withPagePolicy = (next: NextResponse, policy: string | undefined) => {
    if (policy) {
      next.headers.set('Content-Security-Policy', policy);
      // No page of the application uses a device capability, so none may be granted to it
      next.headers.set('Permissions-Policy', PERMISSIONS_POLICY);
    }
    return next;
  };

  let response: NextResponse;
  switch (decision.kind) {
    case 'allow': {
      // A body above the cap of its path, then the per-account limit of a mutating request
      const refused = bodySizeRefusal({ method: request.method, pathname, headers: request.headers }) ?? proxyLimit({ method: request.method, pathname, userId: claims?.sub ?? null, ip: clientIp(request.headers) });
      if (refused) {
        logger.warn('request_refused', { status: refused.status });
        response = refused;
        break;
      }
      const { headers, policy } = forwardedHeaders(page);
      response = withPagePolicy(NextResponse.next({ request: { headers } }), policy);
      break;
    }
    case 'refresh': {
      // The proxy's redirect must be an absolute URL (Next.js parses it); it is served as a path,
      // so the browser never sees the address the server listens on
      const target = new URL('/api/auth/refresh', request.url);
      target.searchParams.set('next', pathname + search);
      response = NextResponse.redirect(target, 307);
      break;
    }
    case 'unauthorised':
      response = problem(401, 'Unauthorised', SESSION_REQUIRED);
      break;
    case 'forbidden':
      if (page && wantsHtml(request)) {
        // A student who opens an admin page in the browser sees the not-found page, not JSON
        const { headers, policy } = forwardedHeaders(true);
        response = withPagePolicy(NextResponse.rewrite(new URL(FORBIDDEN_PAGE_PATH, request.url), { request: { headers } }), policy);
      } else response = problem(403, 'Forbidden', 'This page is for administrators only.');
      break;
  }

  response.headers.set('X-Request-Id', requestId);
  if (csrf) {
    const { name, value, options } = csrfCookie(csrf, config);
    response.cookies.set(name, value, options);
  }
  return response;
}
