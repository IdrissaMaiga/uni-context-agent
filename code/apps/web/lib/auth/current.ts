import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authConfig } from '../config.ts';
import { ACCESS_COOKIE, CSRF_COOKIE } from './cookies.ts';
import type { Role } from './roles.ts';
import { verifyAccessToken, type AccessClaims } from './tokens.ts';

// The session as server components see it. The proxy has already applied the route decision;
// pages verify the token again rather than trusting a header, so a page never renders for a
// request the proxy did not see.

export async function currentClaims(): Promise<AccessClaims | null> {
  const jar = await cookies();
  return verifyAccessToken(jar.get(ACCESS_COOKIE)?.value, authConfig().secret);
}

// For the pages of a role: no session goes to the refresh route, a wrong role to the chat
export async function requireRole(role: Role | 'any', here: string): Promise<AccessClaims> {
  const claims = await currentClaims();
  if (!claims) return redirect(`/api/auth/refresh?next=${encodeURIComponent(here)}`);
  if (role !== 'any' && claims.role !== role) return redirect('/chat');
  return claims;
}

// The CSRF token the proxy gave this browser, for the hidden field of a form
export async function csrfToken(): Promise<string> {
  return (await cookies()).get(CSRF_COOKIE)?.value ?? '';
}
