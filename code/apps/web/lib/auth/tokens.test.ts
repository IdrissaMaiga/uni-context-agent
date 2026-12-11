import { SignJWT, UnsecuredJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { signAccessToken, verifyAccessToken, type AccessClaims } from './tokens.ts';

const secret = new TextEncoder().encode('a-test-secret-of-at-least-32-characters');
const claims: AccessClaims = { sub: '0199e1a2-0000-7000-8000-000000000001', sid: '0199e1a2-0000-7000-8000-0000000000aa', role: 'student' };
const at = new Date('2026-10-13T12:00:00Z');

describe('access tokens', () => {
  it('round-trips the user, the session id and the role', async () => {
    const token = await signAccessToken(claims, secret, 900, at);
    expect(await verifyAccessToken(token, secret, at)).toEqual(claims);
  });

  it('expires after its lifetime', async () => {
    const token = await signAccessToken(claims, secret, 900, at);
    expect(await verifyAccessToken(token, secret, new Date(at.getTime() + 899_000))).not.toBeNull();
    expect(await verifyAccessToken(token, secret, new Date(at.getTime() + 901_000))).toBeNull();
  });

  it('refuses another secret, a changed payload and a missing token', async () => {
    const token = await signAccessToken(claims, secret, 900, at);
    expect(await verifyAccessToken(token, new TextEncoder().encode('another-secret-of-at-least-32-characters'), at)).toBeNull();
    const [header, , signature] = token.split('.');
    const payload = Buffer.from(JSON.stringify({ ...claims, role: 'administrator', exp: Math.floor(at.getTime() / 1000) + 900 })).toString('base64url');
    expect(await verifyAccessToken(`${header}.${payload}.${signature}`, secret, at)).toBeNull();
    expect(await verifyAccessToken(undefined, secret, at)).toBeNull();
    expect(await verifyAccessToken('not.a.token', secret, at)).toBeNull();
  });

  it('refuses an unsigned token', async () => {
    const unsigned = new UnsecuredJWT({ sid: claims.sid, role: 'administrator' })
      .setSubject(claims.sub)
      .setIssuer('rag-assistant')
      .setAudience('rag-assistant/web')
      .setExpirationTime('15m')
      .encode();
    expect(await verifyAccessToken(unsigned, secret)).toBeNull();
  });

  it('refuses a signed token without a session id or with an unknown role', async () => {
    const sign = (payload: Record<string, unknown>) =>
      new SignJWT(payload)
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(claims.sub)
        .setIssuer('rag-assistant')
        .setAudience('rag-assistant/web')
        .setIssuedAt()
        .setExpirationTime('15m')
        .sign(secret);
    expect(await verifyAccessToken(await sign({ role: 'student' }), secret)).toBeNull();
    expect(await verifyAccessToken(await sign({ sid: claims.sid, role: 'root' }), secret)).toBeNull();
    expect(await verifyAccessToken(await sign({ sid: claims.sid, role: 'administrator' }), secret)).toMatchObject({ role: 'administrator' });
  });
});
