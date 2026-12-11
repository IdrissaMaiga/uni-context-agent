import { fetchWithSession } from '../auth/client.ts';

// The browser side of the profile routes (architecture.md, Section 3.1): one fetch helper that
// sends the CSRF token with every mutation, the ETag in If-Match where a route needs it, rotates
// the session when the access token has expired, and reads a failure as a problem detail. Imported
// by the profile components only.

export interface ProblemDetail {
  status: number;
  title: string;
  detail?: string | undefined;
}

export type ApiResult<T> = { ok: true; status: number; body: T; etag: string | null } | { ok: false; status: number; problem: ProblemDetail };

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  csrf?: string | undefined;
  ifMatch?: string | null | undefined;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.csrf) headers['x-csrf-token'] = options.csrf;
  if (options.ifMatch) headers['if-match'] = options.ifMatch;
  let response: Response;
  try {
    response = await fetchWithSession(path, { method: options.method ?? 'GET', headers, body: options.body === undefined ? null : JSON.stringify(options.body) });
  } catch {
    return { ok: false, status: 0, problem: { status: 0, title: 'The connection to the server failed', detail: 'Please try again.' } };
  }
  const etag = response.headers.get('etag');
  if (response.status === 204) return { ok: true, status: 204, body: undefined as T, etag };
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      problem: {
        status: response.status,
        title: typeof json?.title === 'string' ? json.title : `The request failed (HTTP ${response.status})`,
        detail: typeof json?.detail === 'string' ? json.detail : undefined
      }
    };
  }
  return { ok: true, status: response.status, body: json as T, etag };
}

export function problemText(problem: ProblemDetail): string {
  return [problem.title, problem.detail].filter(Boolean).join(': ');
}

// A time as the page shows it, in the university's time zone
export function formatTime(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Budapest', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
