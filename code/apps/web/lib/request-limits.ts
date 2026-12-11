import type { NextResponse } from 'next/server';
import { problem, seeOther } from './http.ts';
import { log } from './log.ts';
import { clientIp, createRateLimiter, rateLimitHeaders, type RateDecision, type RateLimiter } from './rate-limit.ts';

// The request limits of the student-facing routes (architecture.md, Section 9): the public site
// accepts registration from any address and the generator is paid per call, so login and
// registration are limited per client address and the chat per account. Every mutating request of
// a signed-in account is limited per account in the request proxy, and the Neptun link, where a
// password is tried against Neptun, has its own tighter limits per account, per address and per
// Neptun code (audit round 2, item 17 and D10). The limiters live in the memory of the one
// application process (Section 11: a single replica), on globalThis, so that the proxy and the
// routes share them even when the bundler gives each its own copy of this module.

export const LOGIN_WINDOWS = [
  { name: 'minute', limit: 10, windowSeconds: 60 },
  { name: 'day', limit: 200, windowSeconds: 86_400 }
] as const;

// Failed logins per account (the e-mail address as typed, lower-cased), counted only when the
// password is refused, so that a guessing run spread over many addresses still meets a limit
export const LOGIN_ACCOUNT_WINDOWS = [{ name: 'hour', limit: 20, windowSeconds: 3_600 }] as const;

// Refused current passwords of a password change on the profile page, per account, counted like the
// failed logins: only a refused password counts
export const PASSWORD_CHANGE_WINDOWS = [{ name: 'hour', limit: 10, windowSeconds: 3_600 }] as const;

export const REGISTER_WINDOWS = [
  { name: 'hour', limit: 5, windowSeconds: 3_600 },
  { name: 'day', limit: 20, windowSeconds: 86_400 }
] as const;

export const CHAT_WINDOWS = [
  { name: 'minute', limit: 10, windowSeconds: 60 },
  { name: 'day', limit: 300, windowSeconds: 86_400 }
] as const;

// Every mutating request (POST, PUT, PATCH, DELETE) of a signed-in account, in the request proxy
export const USER_MUTATION_WINDOWS = [
  { name: 'minute', limit: 60, windowSeconds: 60 },
  { name: 'day', limit: 3_000, windowSeconds: 86_400 }
] as const;

// POST /api/profile/modules/neptun/link: a link with two-factor authentication takes two posts
export const NEPTUN_LINK_USER_WINDOWS = [
  { name: 'minute', limit: 5, windowSeconds: 60 },
  { name: 'hour', limit: 20, windowSeconds: 3_600 },
  { name: 'day', limit: 50, windowSeconds: 86_400 }
] as const;
export const NEPTUN_LINK_IP_WINDOWS = [
  { name: 'hour', limit: 60, windowSeconds: 3_600 },
  { name: 'day', limit: 200, windowSeconds: 86_400 }
] as const;
// Attempts at one Neptun code from any account, so that several accounts cannot share the work
export const NEPTUN_CODE_WINDOWS = [
  { name: 'hour', limit: 10, windowSeconds: 3_600 },
  { name: 'day', limit: 30, windowSeconds: 86_400 }
] as const;

// GET /api/health for anonymous callers, per address
export const HEALTH_WINDOWS = [{ name: 'minute', limit: 30, windowSeconds: 60 }] as const;

export interface RequestLimits {
  login: RateLimiter;
  loginAccount: RateLimiter;
  passwordChange: RateLimiter;
  register: RateLimiter;
  chat: RateLimiter;
  user: RateLimiter;
  neptunLinkUser: RateLimiter;
  neptunLinkIp: RateLimiter;
  neptunCode: RateLimiter;
  health: RateLimiter;
}

export function createRequestLimits(now?: () => number): RequestLimits {
  const options = (windows: readonly { name: string; limit: number; windowSeconds: number }[]) => ({ windows, ...(now && { now }) });
  return {
    login: createRateLimiter(options(LOGIN_WINDOWS)),
    loginAccount: createRateLimiter(options(LOGIN_ACCOUNT_WINDOWS)),
    passwordChange: createRateLimiter(options(PASSWORD_CHANGE_WINDOWS)),
    register: createRateLimiter(options(REGISTER_WINDOWS)),
    chat: createRateLimiter(options(CHAT_WINDOWS)),
    user: createRateLimiter(options(USER_MUTATION_WINDOWS)),
    neptunLinkUser: createRateLimiter(options(NEPTUN_LINK_USER_WINDOWS)),
    neptunLinkIp: createRateLimiter(options(NEPTUN_LINK_IP_WINDOWS)),
    neptunCode: createRateLimiter(options(NEPTUN_CODE_WINDOWS)),
    health: createRateLimiter(options(HEALTH_WINDOWS))
  };
}

const holder = globalThis as typeof globalThis & { ragRequestLimits?: RequestLimits };
export function requestLimits(): RequestLimits {
  return (holder.ragRequestLimits ??= createRequestLimits());
}

// A 429 problem with the limit header fields of the decision
export function limited(decision: RateDecision, title: string, detail: string): NextResponse {
  const response = problem(429, title, detail);
  for (const [name, value] of Object.entries(rateLimitHeaders(decision))) response.headers.set(name, value);
  return response;
}

// A refused form post of login or registration returns to its form with a notice, a script gets
// the problem detail; both carry Retry-After
export function limitedForm(decision: RateDecision, page: '/login' | '/register', json: boolean): NextResponse {
  if (json) return limited(decision, 'Too many requests', 'Too many attempts from this address. Wait a little and try again.');
  const response = seeOther(`${page}?error=limited`);
  for (const [name, value] of Object.entries(rateLimitHeaders(decision))) response.headers.set(name, value);
  return response;
}

export function limitedChat(decision: RateDecision): NextResponse {
  return limited(decision, 'Too many questions', 'You have asked many questions in a short time. Wait a little and ask again.');
}

export const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const NEPTUN_LINK_PATH = '/api/profile/modules/neptun/link';

// The limits the request proxy applies to a signed-in request before any route runs: the
// per-account limit of every mutating request, and for a Neptun link attempt the limits per account
// and per address. Null when the request is admitted.
export function proxyLimit(input: { method: string; pathname: string; userId: string | null; ip: string }, limits: RequestLimits = requestLimits()): NextResponse | null {
  const method = input.method.toUpperCase();
  if (!input.userId || !MUTATING_METHODS.has(method)) return null;
  const user = limits.user.check(`user:${input.userId}`);
  if (!user.allowed) return limited(user, 'Too many requests', 'This account has sent many changes in a short time. Wait a little and try again.');
  if (method === 'POST' && input.pathname === NEPTUN_LINK_PATH) {
    const byUser = limits.neptunLinkUser.check(`user:${input.userId}`);
    if (!byUser.allowed) return limited(byUser, 'Too many Neptun attempts', 'This account has tried to link Neptun many times. Wait a little and try again.');
    const byIp = limits.neptunLinkIp.check(`ip:${input.ip}`);
    if (!byIp.allowed) return limited(byIp, 'Too many Neptun attempts', 'Many Neptun links were tried from this address. Wait a little and try again.');
  }
  return null;
}

// The limit per Neptun code, for the Neptun link handler once it has read the body: null when the
// attempt may go on, otherwise the 429 answer. The code is compared without regard to case and is
// never logged.
export function checkNeptunLinkAttempt(neptunCode: string, limits: RequestLimits = requestLimits()): NextResponse | null {
  const decision = limits.neptunCode.check(`neptun:${neptunCode.trim().toUpperCase()}`);
  if (decision.allowed) return null;
  log.warn('neptun_link_limited', { scope: 'neptun_code' });
  return limited(decision, 'Too many Neptun attempts', 'This Neptun code was tried many times. Wait a little and try again.');
}

// Request body caps (audit round 2, D22). The server's Caddy accepts 52 MB on upload paths
// (/api/admin/sources, /api/admin/documents/*/versions) and 2 MB elsewhere; the application
// sets a cap per route family within those limits. The request proxy refuses a body whose Content-Length is
// above the cap of its path (413), and a mutating API request sent in chunks without a length
// (411), so a route behind the proxy never receives more than its cap; readLimitedBytes enforces
// the same cap while it reads, for the routes the proxy does not see and as a second line.
export const BODY_LIMITS = {
  // The JSON and form routes in general
  default: 64 * 1024,
  // Login, registration, refresh and logout forms
  auth: 16 * 1024,
  // One question with its conversation id
  chat: 32 * 1024,
  // The admin forms (source and document metadata)
  admin: 256 * 1024,
  // A source upload of the admin page (Section 9: type, signature and size are checked): regulation
  // PDFs often exceed 2 MB, so the upload paths take 50 MB, as Caddy's site block allows for them
  upload: 50 * 1024 * 1024,
  // One JSON-RPC message of the MCP endpoint
  mcp: 32 * 1024
} as const;

// The new-source route takes an uploaded file and a pasted text, so it has the upload cap too
const UPLOAD_PATH = /^\/api\/admin\/(?:sources$|(?:documents\/[^/]+\/versions|uploads)(?:\/|$))/u;
const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function bodyLimitFor(pathname: string): number {
  if (pathname === '/api/mcp') return BODY_LIMITS.mcp;
  if (UPLOAD_PATH.test(pathname)) return BODY_LIMITS.upload;
  if (under(pathname, '/api/auth')) return BODY_LIMITS.auth;
  if (pathname === '/api/chat') return BODY_LIMITS.chat;
  if (under(pathname, '/api/admin')) return BODY_LIMITS.admin;
  return BODY_LIMITS.default;
}

// The proxy's check of the declared body size: null when admitted
export function bodySizeRefusal(input: { method: string; pathname: string; headers: Headers }): NextResponse | null {
  const method = input.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  const declared = input.headers.get('content-length');
  const cap = bodyLimitFor(input.pathname);
  if (declared === null) {
    // A body sent in chunks has no declared length; the API routes are posted by the pages' own
    // scripts and forms, which always declare it
    if (input.headers.get('transfer-encoding') && under(input.pathname, '/api')) return problem(411, 'Length required', 'Send the request body with a Content-Length.');
    return null;
  }
  if (!/^\d+$/u.test(declared.trim())) return problem(400, 'Bad request', 'The Content-Length is not a number.');
  if (Number(declared) > cap) return problem(413, 'Content too large', `The request body may hold at most ${cap} bytes.`);
  return null;
}

export class BodyTooLargeError extends Error {
  readonly limit: number;
  constructor(limit: number) {
    super(`the request body exceeds ${limit} bytes`);
    this.name = 'BodyTooLargeError';
    this.limit = limit;
  }
}

// The body as bytes, read up to the cap and no further: a larger body throws BodyTooLargeError
// without being read whole, whether or not it declared its length
export async function readLimitedBytes(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(request.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > limit) throw new BodyTooLargeError(limit);
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError(limit);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readLimitedText(request: Request, limit: number): Promise<string> {
  return new TextDecoder().decode(await readLimitedBytes(request, limit));
}

// A JSON body under the cap of its path: the parsed value, null when it is empty or not JSON; a
// larger body throws BodyTooLargeError, which the caller answers with tooLarge(error)
export async function readLimitedJson(request: Request, limit: number = bodyLimitFor(new URL(request.url).pathname)): Promise<unknown> {
  const text = await readLimitedText(request, limit);
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

// The fields of a form under the cap (application/x-www-form-urlencoded or multipart/form-data)
export async function readLimitedForm(request: Request, limit: number = bodyLimitFor(new URL(request.url).pathname)): Promise<FormData> {
  const bytes = await readLimitedBytes(request, limit);
  return new Response(bytes, { headers: { 'content-type': request.headers.get('content-type') ?? 'application/x-www-form-urlencoded' } }).formData();
}

export function tooLarge(error: BodyTooLargeError): NextResponse {
  return problem(413, 'Content too large', `The request body may hold at most ${error.limit} bytes.`);
}

export { clientIp };
