import type { NextRequest } from 'next/server';
import { authConfig } from './lib/config.ts';
import { guardRequest } from './lib/auth/proxy-handler.ts';

// Next.js 16 request proxy (the former middleware): session check and route protection
export function proxy(request: NextRequest) {
  return guardRequest(request, authConfig());
}

export const config = {
  // Static assets (the tab icon and the logo files) are public and skip the session check, and so
  // does the public API of Section 6.6 (guard.ts lists it as public too): it needs no session, and
  // skipping the proxy keeps the CSRF cookie of the browser pages off its answers
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|logo.svg|logo-mark.svg|robots.txt|api/v1/|api/mcp|llms.txt|openapi.json).*)']
};
