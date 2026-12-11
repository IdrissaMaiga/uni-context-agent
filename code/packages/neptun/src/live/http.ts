import { NeptunLinkExpiredError } from '../port.ts';

// The HTTP client of the live adapter (docs/neptun-port.md, Section 4): one base URL, JSON in and
// out, a timeout per request, the bearer token and the login cookies of the session on every
// request. It knows nothing of the endpoints; endpoints.ts names them. The password and the
// one-time code pass through the login request only (adapter.ts) and are never kept here.

// The student web of the Óbuda instance (docs/neptun-shapes.md)
export const OBUDA_BASE_URL = 'https://neptun.uni-obuda.hu/ujhallgato/api/';
export const DEFAULT_TIMEOUT_MS = 30_000;
// The locale id the official client sends with the login (Hungarian)
export const LCID = 1038;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface HttpOptions {
  baseUrl?: string | undefined;
  fetch?: FetchLike | undefined;
  timeoutMs?: number | undefined;
}

// What a request carries of the link: the bearer token (null before login) and the login cookies
export interface LiveSession {
  token: string | null;
  cookies: readonly string[];
}

export const NO_SESSION: LiveSession = { token: null, cookies: [] };

// Any answer that is not what the endpoint promises; the status stays on the server for the log
export class NeptunHttpError extends Error {
  readonly status: number;
  readonly endpoint: string;

  constructor(endpoint: string, status: number) {
    super(`Neptun answered HTTP ${status} to ${endpoint}`);
    this.name = 'NeptunHttpError';
    this.status = status;
    this.endpoint = endpoint;
  }
}

export interface HttpAnswer {
  status: number;
  // The JSON body, or null when the body is empty or not JSON
  body: unknown;
  // The cookies the answer set, as name=value pairs
  setCookies: readonly string[];
}

export type QueryParams = Readonly<Record<string, string | number>>;

export interface HttpClient {
  readonly baseUrl: string;
  get(endpoint: string, session: LiveSession, params?: QueryParams): Promise<HttpAnswer>;
  post(endpoint: string, session: LiveSession, body?: unknown): Promise<HttpAnswer>;
}

// The name=value pairs of the Set-Cookie headers of an answer, attributes dropped
function setCookiesOf(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const raw = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  return raw.map(cookie => cookie.split(';', 1)[0]?.trim() ?? '').filter(Boolean);
}

// The cookies of a session after an answer: a cookie set again replaces the one of the same name
export function mergeCookies(cookies: readonly string[], setCookies: readonly string[]): string[] {
  const merged = new Map<string, string>();
  for (const cookie of [...cookies, ...setCookies]) {
    const name = cookie.split('=', 1)[0] ?? cookie;
    merged.set(name, cookie);
  }
  return [...merged.values()];
}

// The payload of an answer: the `data` field of the envelope, or the body itself when it has none
export function unwrap(body: unknown): unknown {
  if (typeof body === 'object' && body !== null && 'data' in body) return (body as { data: unknown }).data;
  return body;
}

export function createHttpClient(options: HttpOptions = {}): HttpClient {
  const baseUrl = `${(options.baseUrl ?? OBUDA_BASE_URL).replace(/\/+$/u, '')}/`;
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request(method: 'GET' | 'POST', endpoint: string, session: LiveSession, params?: QueryParams, body?: unknown): Promise<HttpAnswer> {
    const url = new URL(endpoint, baseUrl);
    if (params) for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (session.token) headers.Authorization = `Bearer ${session.token}`;
    if (session.cookies.length > 0) headers.Cookie = session.cookies.join('; ');
    const response = await fetchImpl(url.href, {
      method,
      headers,
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual'
    });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    return { status: response.status, body: parsed, setCookies: setCookiesOf(response) };
  }

  return {
    baseUrl,
    get: (endpoint, session, params) => request('GET', endpoint, session, params),
    post: (endpoint, session, body) => request('POST', endpoint, session, undefined, body ?? {})
  };
}

// The answer of an endpoint a linked session reads: 401 means the token is no longer valid (the
// link has expired), anything but 200 is an unexpected answer
export function expectOk(endpoint: string, answer: HttpAnswer): unknown {
  if (answer.status === 401) throw new NeptunLinkExpiredError();
  if (answer.status !== 200) throw new NeptunHttpError(endpoint, answer.status);
  return unwrap(answer.body);
}
