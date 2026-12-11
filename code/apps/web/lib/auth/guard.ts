import type { AccessClaims } from './tokens.ts';

// Route protection (architecture.md, Sections 3.2 and 9). Every path needs a login unless it is
// listed as public; the admin pages and routes need the administrator role. The proxy applies the
// decision before any page or route runs, and the admin layout checks the role again on the server.

export type Area = 'public' | 'student' | 'admin';

export type Decision =
  | { kind: 'allow' }
  // A page without a valid access token: try the refresh token, then the login page
  | { kind: 'refresh' }
  // An API route without a valid access token
  | { kind: 'unauthorised' }
  | { kind: 'forbidden' };

// Public: the login and registration screens, the authentication routes, the health route, and
// the public API for AI models of Section 6.6 with its developer page, which need no login by design
// and the addresses of uploaded files and pasted texts, whose routes check the public flag themselves,
// and the source archive of the thesis, which the thesis portal links without a login
const PUBLIC_PREFIXES = ['/login', '/register', '/api/auth', '/api/health', '/api/v1', '/api/mcp', '/llms.txt', '/openapi.json', '/developers', '/sources', '/archive'];
const ADMIN_PREFIXES = ['/admin', '/api/admin'];

// True when the path is the prefix itself or lies below it ("/admin/x", not "/administration")
function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function classify(pathname: string): Area {
  if (ADMIN_PREFIXES.some(prefix => under(pathname, prefix))) return 'admin';
  if (PUBLIC_PREFIXES.some(prefix => under(pathname, prefix))) return 'public';
  return 'student';
}

export function isApi(pathname: string): boolean {
  return under(pathname, '/api');
}

// The pages of the signed-in area (the route groups (chat) and (auth)/profile, and the root, which
// sends to the chat). A signed-out request for one of them is sent to the refresh route; any other
// path outside the public and admin areas is not a page of the application, so the proxy lets it
// through and Next.js answers 404 with the not-found page instead of a redirect to the login. Each
// of these pages checks the session again on the server (lib/auth/current.ts), so a page missing
// from this list is still never served without a session. A new student page is added here.
const STUDENT_PAGES = ['/chat', '/profile'];

export function isStudentPage(pathname: string): boolean {
  return pathname === '/' || STUDENT_PAGES.some(prefix => under(pathname, prefix));
}

export function decide(pathname: string, claims: AccessClaims | null): Decision {
  const area = classify(pathname);
  if (area === 'public') return { kind: 'allow' };
  if (!claims) {
    if (isApi(pathname)) return { kind: 'unauthorised' };
    // An unknown page answers 404 rather than the login (audit round 2, D26)
    if (area === 'student' && !isStudentPage(pathname)) return { kind: 'allow' };
    return { kind: 'refresh' };
  }
  if (area === 'admin' && claims.role !== 'administrator') return { kind: 'forbidden' };
  return { kind: 'allow' };
}

// Control characters, white space and other separators, which browsers drop from a URL before
// they parse it ("/\t/evil.example" is read as "//evil.example")
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Z}\s]/gu;
const LITERAL_CONTROL = /[\p{Cc}\p{Cf}]/u;
// One "/" followed by a character that is neither "/" nor a backslash
const SINGLE_SLASH_PATH = /^\/[^/\\]/u;

// The value as a browser could finally read it: percent-decoded until it no longer changes (at
// most a few rounds), with the invisible characters removed after every round; null when it is
// not valid percent-encoding or keeps changing
function readable(value: string): string | null {
  let current = value.replace(INVISIBLE, '');
  for (let round = 0; round < 4; round++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return null;
    }
    decoded = decoded.replace(INVISIBLE, '');
    if (decoded === current) return current;
    current = decoded;
  }
  return null;
}

const pathOf = (value: string) => value.split(/[?#]/u, 1)[0] ?? '';

// A same-site page to return to after login; anything else falls back to the chat. The value is
// accepted only when, decoded and stripped of control and white-space characters, it is a path
// that starts with one "/" followed by a character that is neither "/" nor a backslash (audit
// round 2, D1: "/%09/evil.example", "//evil", "/\evil" and "/%2F%2Fevil" all fall back). A value
// with a literal control character is refused outright, so none can reach a Location header.
export function safeNext(next: string | null | undefined, fallback = '/chat'): string {
  if (!next || next.length > 2048 || LITERAL_CONTROL.test(next)) return fallback;
  const seen = readable(next);
  if (seen === null || !SINGLE_SLASH_PATH.test(seen) || !SINGLE_SLASH_PATH.test(next)) return fallback;
  if (isApi(pathOf(seen)) || isApi(pathOf(next))) return fallback;
  return next;
}
