import { parseRateLimit, type RateWindow } from '../rate-limit.ts';

// Configuration of the public API (architecture.md, Section 11): PUBLIC_RATE_LIMIT, the windows
// per IP address ("20/minute,500/day" by default), PUBLIC_DAILY_MODEL_CALLS, the global daily cap
// on the model calls behind the context (2000 by default), and PUBLIC_BASE_URL, the address the
// documents name (the public host by default, so that an answer never names the address the
// server listens on inside its container). PUBLIC_API_DEPRECATION and PUBLIC_API_SUNSET, two
// dates, announce the end of this major version (/api/v1/) with the Deprecation field of RFC 9745
// and the Sunset field of RFC 8594 on every answer, and PUBLIC_API_DEPRECATION_LINK names the page
// that explains the change; while they are empty nothing is announced (audit round 2, item 23).

export const DEFAULT_PUBLIC_RATE_LIMIT = '20/minute,500/day';
export const DEFAULT_PUBLIC_DAILY_MODEL_CALLS = 2000;
export const DEFAULT_PUBLIC_BASE_URL = 'https://uni-context-agent.iditechs.com';

export interface Deprecation {
  // When the version is (or was) deprecated
  deprecatedAt: Date | null;
  // When it is withdrawn
  sunsetAt: Date | null;
  // The page that explains the change and the successor
  link: string | null;
}

export interface PublicApiConfig {
  perIp: RateWindow[];
  dailyModelCalls: number;
  baseUrl: string;
  deprecation: Deprecation | null;
}

function parseDate(name: string, value: string | undefined): Date | null {
  const text = value?.trim();
  if (!text) return null;
  const date = new Date(text);
  if (!/^\d{4}-\d{2}-\d{2}/u.test(text) || Number.isNaN(date.getTime())) throw new Error(`${name} must be a date such as 2027-06-30 or 2027-06-30T00:00:00Z`);
  return date;
}

export function loadDeprecation(env: Record<string, string | undefined>): Deprecation | null {
  const deprecatedAt = parseDate('PUBLIC_API_DEPRECATION', env.PUBLIC_API_DEPRECATION);
  const sunsetAt = parseDate('PUBLIC_API_SUNSET', env.PUBLIC_API_SUNSET);
  const link = env.PUBLIC_API_DEPRECATION_LINK?.trim() || null;
  if (link !== null && !/^https?:\/\/\S+$/u.test(link)) throw new Error('PUBLIC_API_DEPRECATION_LINK must be an http or https URL');
  if (sunsetAt && deprecatedAt && sunsetAt < deprecatedAt) throw new Error('PUBLIC_API_SUNSET must not lie before PUBLIC_API_DEPRECATION');
  if (!deprecatedAt && !sunsetAt) return null;
  return { deprecatedAt, sunsetAt, link };
}

// The header fields of the announcement: Deprecation as an RFC 9651 date ("@" and the seconds
// since the epoch), Sunset as an HTTP date, and Link with the relation types the two RFCs register
export function deprecationHeaders(deprecation: Deprecation | null): Record<string, string> {
  if (!deprecation) return {};
  const headers: Record<string, string> = {};
  if (deprecation.deprecatedAt) headers.Deprecation = `@${Math.floor(deprecation.deprecatedAt.getTime() / 1000)}`;
  if (deprecation.sunsetAt) headers.Sunset = deprecation.sunsetAt.toUTCString();
  if (deprecation.link) headers.Link = [deprecation.deprecatedAt && `<${deprecation.link}>; rel="deprecation"; type="text/html"`, deprecation.sunsetAt && `<${deprecation.link}>; rel="sunset"; type="text/html"`].filter(Boolean).join(', ');
  return headers;
}

export function loadPublicConfig(env: Record<string, string | undefined>): PublicApiConfig {
  const calls = env.PUBLIC_DAILY_MODEL_CALLS?.trim();
  const dailyModelCalls = calls ? Number(calls) : DEFAULT_PUBLIC_DAILY_MODEL_CALLS;
  if (!Number.isInteger(dailyModelCalls) || dailyModelCalls < 0) throw new Error('PUBLIC_DAILY_MODEL_CALLS must be a whole number');
  const baseUrl = (env.PUBLIC_BASE_URL?.trim() || DEFAULT_PUBLIC_BASE_URL).replace(/\/$/, '');
  if (!/^https?:\/\/[^/]+$/u.test(baseUrl)) throw new Error('PUBLIC_BASE_URL must be an origin such as https://example.org');
  return { perIp: parseRateLimit(env.PUBLIC_RATE_LIMIT?.trim() || DEFAULT_PUBLIC_RATE_LIMIT), dailyModelCalls, baseUrl, deprecation: loadDeprecation(env) };
}
