import { INTEGER_PARAMETERS, LIST_PARAMETERS, PROBLEM_TYPES, problemTypeUri, ResponseFormatSchema, type Problem, type ProblemType, type ResponseFormat } from '@rag/shared';
import { CACHE_TTL_SECONDS } from './cache.ts';

// The HTTP side of the public API (architecture.md, Section 6.6): query parsing, the choice
// between JSON and Markdown, problem details (RFC 9457) and the header fields every answer
// carries. The resources are public and read-only, so any origin may read them, without
// credentials; search engines are asked not to index them.

// The request fields of a query string: a list parameter is comma-separated (and may repeat), an
// integer parameter is converted when it is an integer; the schema decides the rest
export function queryObject(params: URLSearchParams, fields: Iterable<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of fields) {
    const values = params.getAll(name);
    if (values.length === 0) continue;
    if (LIST_PARAMETERS.has(name)) {
      out[name] = values
        .flatMap(value => value.split(','))
        .map(value => value.trim())
        .filter(Boolean);
    } else {
      const value = values.at(-1)!;
      out[name] = INTEGER_PARAMETERS.has(name) && /^-?\d+$/u.test(value.trim()) ? Number(value.trim()) : value;
    }
  }
  return out;
}

// The format of the answer: the format parameter when given, otherwise Markdown when the Accept
// field prefers text/markdown or text/plain to application/json, otherwise JSON
export function chooseFormat(request: Request): { ok: true; format: ResponseFormat } | { ok: false; detail: string } {
  const explicit = new URL(request.url).searchParams.get('format');
  if (explicit !== null) {
    const parsed = ResponseFormatSchema.safeParse(explicit.trim().toLowerCase());
    return parsed.success ? { ok: true, format: parsed.data } : { ok: false, detail: 'format must be json or markdown.' };
  }
  const accept = request.headers.get('accept');
  if (!accept) return { ok: true, format: 'json' };
  let json = -1;
  let markdown = -1;
  accept.split(',').forEach((range, index) => {
    const [type = '', ...params] = range.split(';').map(part => part.trim().toLowerCase());
    const q = Number(params.find(param => param.startsWith('q='))?.slice(2) ?? 1);
    const weight = (Number.isFinite(q) ? q : 0) - index * 1e-6;
    if (type === 'application/json' || type === 'application/*' || type === 'application/problem+json') json = Math.max(json, weight);
    if (type === 'text/markdown' || type === 'text/plain' || type === 'text/*') markdown = Math.max(markdown, weight);
  });
  return { ok: true, format: markdown > 0 && markdown > json ? 'markdown' : 'json' };
}

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'RateLimit, RateLimit-Policy, Retry-After, X-Request-Id, X-Cache, Deprecation, Sunset, Link',
  'Access-Control-Max-Age': '86400'
};

export interface AnswerParts {
  status: number;
  body: string;
  contentType: string;
  // Cached by clients and proxies for ten minutes
  cacheable: boolean;
  // The answer depends on the Accept field
  negotiated?: boolean;
  headers?: Record<string, string>;
}

export function finish(parts: AnswerParts, requestId: string, extra: Record<string, string> = {}): Response {
  const headers = new Headers({
    ...CORS_HEADERS,
    'Content-Type': parts.contentType,
    'Cache-Control': parts.cacheable ? `public, max-age=${CACHE_TTL_SECONDS}` : 'no-store',
    'X-Request-Id': requestId,
    'X-Robots-Tag': 'noindex',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
    ...parts.headers
  });
  if (parts.negotiated) headers.set('Vary', 'Accept');
  return new Response(parts.body, { status: parts.status, headers });
}

export function jsonParts(value: unknown, cacheable = true): AnswerParts {
  return { status: 200, body: JSON.stringify(value), contentType: 'application/json; charset=utf-8', cacheable, negotiated: true };
}

export function markdownParts(text: string, cacheable = true): AnswerParts {
  return { status: 200, body: text, contentType: 'text/markdown; charset=utf-8', cacheable, negotiated: true };
}

export function problemParts(
  baseUrl: string,
  requestId: string,
  type: ProblemType,
  detail?: string,
  options: { errors?: Problem['errors']; retryAfterSeconds?: number | undefined } = {}
): AnswerParts {
  const { status, title } = PROBLEM_TYPES[type];
  const problem: Problem = {
    type: problemTypeUri(baseUrl, type),
    title,
    status,
    ...(detail && { detail }),
    instance: `urn:uuid:${requestId}`,
    ...(options.errors && options.errors.length > 0 && { errors: options.errors })
  };
  return {
    status,
    body: JSON.stringify(problem),
    contentType: 'application/problem+json',
    cacheable: false,
    ...(options.retryAfterSeconds !== undefined && { headers: { 'Retry-After': String(options.retryAfterSeconds) } })
  };
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
