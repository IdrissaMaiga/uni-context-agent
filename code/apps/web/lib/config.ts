import { readProjectEnv } from '@rag/shared';
import { z } from 'zod';

// Configuration of the web application (architecture.md, Sections 9 and 11). It comes from
// code/.env in development and from the environment of the Compose service in production; a
// variable set in the process environment takes precedence. It is read at request time, never at
// build time, so `next build` needs no secret.

type Env = Record<string, string | undefined>;

// An access token lives 15 minutes; the session it belongs to ends at the latest 12 hours after
// login, which also caps the Neptun link held under its `sid` (Section 8.2)
export const ACCESS_TTL_SECONDS = 15 * 60;
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
// A refresh token replaced less than this long ago is answered as stale, not as reuse: two
// requests of one page can carry the same token before the browser stores the new one
export const ROTATION_GRACE_SECONDS = 30;

export interface AuthConfig {
  secret: Uint8Array;
  accessTtlSeconds: number;
  sessionTtlSeconds: number;
  graceSeconds: number;
  secureCookies: boolean;
  // Registration is open to these e-mail domains only; empty means any domain
  registrationDomains: readonly string[];
}

const SecretSchema = z.string().trim().min(32, 'JWT_SECRET must hold at least 32 characters');

export function parseDomains(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map(domain => domain.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

export function loadAuthConfig(env: Env = readProjectEnv(), nodeEnv: string | undefined = process.env.NODE_ENV): AuthConfig {
  return {
    secret: new TextEncoder().encode(SecretSchema.parse(env.JWT_SECRET)),
    accessTtlSeconds: ACCESS_TTL_SECONDS,
    sessionTtlSeconds: SESSION_TTL_SECONDS,
    graceSeconds: ROTATION_GRACE_SECONDS,
    // Browsers keep Secure cookies on http://localhost, but not on a LAN address in development
    secureCookies: nodeEnv === 'production',
    registrationDomains: parseDomains(env.REGISTRATION_DOMAINS)
  };
}

let cached: AuthConfig | undefined;

export function authConfig(): AuthConfig {
  cached ??= loadAuthConfig();
  return cached;
}
