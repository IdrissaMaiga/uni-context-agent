import { CSRF_COOKIE } from './cookies.ts';

// The browser side of the session (architecture.md, Section 9). The access token lives 15 minutes
// and the chat and profile pages live longer, so a request the server refuses with the session
// problem detail rotates the session through POST /api/auth/refresh, the route's entry for
// scripts, and is sent once more. Requests refused together share one rotation. A session that
// cannot be rotated sends the browser to the login page, which comes back to the page afterwards.
// The page components import this file: no runtime import of anything server-side.

// The title of the problem detail every route answers without a valid session; a 401 with another
// title (Neptun refusing a login) belongs to the caller
export const SESSION_PROBLEM_TITLE = 'Unauthorised';

// The request header of the double-submit check (lib/auth/csrf.ts, which the browser does not load)
const CSRF_HEADER = 'x-csrf-token';

export type RefreshOutcome = 'rotated' | 'ended';

export interface SessionClient {
  fetch: typeof fetch;
  // The CSRF token the rotation request carries: the page's copy of the cookie
  csrf(): string | null;
  // Where the browser goes when the session has ended
  toLogin(): void;
}

export function csrfTokenFromCookie(cookie: string): string | null {
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === CSRF_COOKIE) return rest.join('=') || null;
  }
  return null;
}

// The client of the browser: its fetch, the CSRF cookie of the page and the login page
export function browserSessionClient(): SessionClient {
  return {
    fetch: (input, init) => fetch(input, init),
    csrf: () => csrfTokenFromCookie(document.cookie),
    toLogin: () => window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
  };
}

let inFlight: Promise<RefreshOutcome> | null = null;

// One rotation at a time: requests refused together wait for the same one
export function refreshSession(client: SessionClient): Promise<RefreshOutcome> {
  inFlight ??= (async () => {
    try {
      const response = await client.fetch('/api/auth/refresh', { method: 'POST', headers: { [CSRF_HEADER]: client.csrf() ?? '' } });
      // 409: another request rotated the session a moment ago, and the browser holds its cookies
      return response.ok || response.status === 409 ? 'rotated' : 'ended';
    } catch {
      return 'ended';
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

async function sessionRefused(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  const body = (await response.clone().json().catch(() => null)) as { title?: unknown } | null;
  return body?.title === SESSION_PROBLEM_TITLE;
}

// fetch for the routes of the application: a request the session check refused is sent again
// once the session is rotated
export async function fetchWithSession(input: string, init?: RequestInit, client: SessionClient = browserSessionClient()): Promise<Response> {
  const response = await client.fetch(input, init);
  if (!(await sessionRefused(response))) return response;
  if ((await refreshSession(client)) === 'rotated') return client.fetch(input, init);
  client.toLogin();
  return response;
}
