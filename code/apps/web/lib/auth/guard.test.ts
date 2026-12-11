import { describe, expect, it } from 'vitest';
import { classify, decide, safeNext } from './guard.ts';
import type { AccessClaims } from './tokens.ts';

const student: AccessClaims = { sub: 'u1', sid: 's1', role: 'student' };
const admin: AccessClaims = { sub: 'u2', sid: 's2', role: 'administrator' };

describe('route classification', () => {
  it('keeps the login, the authentication routes, the health route and the public API open', () => {
    for (const path of ['/login', '/register', '/api/auth/login', '/api/auth/refresh', '/api/health', '/api/v1/context', '/api/mcp', '/llms.txt', '/openapi.json', '/developers', '/archive/thesis-source.zip']) {
      expect(classify(path), path).toBe('public');
    }
  });

  it('puts the admin pages and routes in the admin area by path segment', () => {
    for (const path of ['/admin', '/admin/sources', '/api/admin', '/api/admin/sources/1']) expect(classify(path), path).toBe('admin');
    for (const path of ['/administration', '/api/administrator', '/loginx', '/api/healthz']) expect(classify(path), path).toBe('student');
  });

  it('needs a login everywhere else', () => {
    for (const path of ['/', '/chat', '/profile', '/api/chat', '/api/conversations', '/api/profile/modules']) expect(classify(path), path).toBe('student');
  });
});

describe('route decisions', () => {
  it('sends pages without a session to the refresh route and refuses API routes', () => {
    expect(decide('/chat', null)).toEqual({ kind: 'refresh' });
    expect(decide('/admin', null)).toEqual({ kind: 'refresh' });
    expect(decide('/api/chat', null)).toEqual({ kind: 'unauthorised' });
    expect(decide('/api/admin/sources', null)).toEqual({ kind: 'unauthorised' });
  });

  it('lets students into the student area only', () => {
    expect(decide('/chat', student)).toEqual({ kind: 'allow' });
    expect(decide('/profile', student)).toEqual({ kind: 'allow' });
    expect(decide('/admin', student)).toEqual({ kind: 'forbidden' });
    expect(decide('/api/admin/documents', student)).toEqual({ kind: 'forbidden' });
  });

  it('lets administrators everywhere', () => {
    for (const path of ['/chat', '/profile', '/admin', '/api/admin/jobs']) expect(decide(path, admin), path).toEqual({ kind: 'allow' });
  });

  it('allows public paths with or without a session', () => {
    expect(decide('/login', null)).toEqual({ kind: 'allow' });
    expect(decide('/api/health', student)).toEqual({ kind: 'allow' });
  });
});

describe('return path after login', () => {
  it('keeps same-site pages', () => {
    expect(safeNext('/profile')).toBe('/profile');
    expect(safeNext('/admin?tab=jobs')).toBe('/admin?tab=jobs');
  });

  it('falls back to the chat for anything else', () => {
    for (const next of [undefined, null, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'chat', '/api/auth/logout', '/api?x=1']) {
      expect(safeNext(next), String(next)).toBe('/chat');
    }
  });

  // Audit round 2, D1: browsers drop tabs and newlines before they parse the Location value, and
  // an encoded slash may be decoded by a later hop
  it('refuses a value that becomes protocol-relative once decoded and stripped', () => {
    const attacks = [
      '/%09/evil.example',
      '/\t/evil.example',
      '/\n/evil.example',
      '/ /evil.example',
      '/ /evil.example',
      '/​/evil.example',
      '//evil',
      '/\\evil',
      '/%5Cevil',
      '/%2F%2Fevil',
      '/%2F/evil',
      '/%252F%252Fevil',
      '%2F%2Fevil',
      '/%E0%A4%A',
      '/%2561pi/auth/logout',
      '/%61pi/auth/logout'
    ];
    for (const next of attacks) expect(safeNext(next), JSON.stringify(next)).toBe('/chat');
  });

  it('keeps ordinary paths with an encoded query', () => {
    expect(safeNext('/chat?c=018f%2Dabc')).toBe('/chat?c=018f%2Dabc');
    expect(safeNext('/admin/documents/1?tab=versions', '/admin')).toBe('/admin/documents/1?tab=versions');
  });
});

describe('unknown pages', () => {
  it('lets a signed-out request for an unknown page through, so that it answers 404', () => {
    for (const path of ['/nonexistent', '/chatroom', '/wp-login.php', '/profiles']) expect(decide(path, null), path).toEqual({ kind: 'allow' });
  });

  it('still sends the known student pages and the admin area to the refresh route', () => {
    for (const path of ['/', '/chat', '/chat/x', '/profile', '/profile/complete', '/admin', '/admin/unknown']) expect(decide(path, null), path).toEqual({ kind: 'refresh' });
  });
});
