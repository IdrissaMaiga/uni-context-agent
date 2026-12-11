import { jwtVerify, SignJWT } from 'jose';
import { isRole, type Role } from './roles.ts';

// The access token: a JWT signed with HS256 under JWT_SECRET, carried in an httpOnly cookie
// (architecture.md, Section 9). `sub` is the user id, `role` the role at the time of issue and
// `sid` the session id, which survives every rotation and keys the in-process session store of
// Section 8.2. A role change takes effect at the next rotation, within the token's 15 minutes.

const ISSUER = 'rag-assistant';
const AUDIENCE = 'rag-assistant/web';

export interface AccessClaims {
  sub: string;
  sid: string;
  role: Role;
}

export async function signAccessToken(claims: AccessClaims, secret: Uint8Array, ttlSeconds: number, now: Date = new Date()): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return new SignJWT({ sid: claims.sid, role: claims.role })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + ttlSeconds)
    .sign(secret);
}

// Null for a missing, malformed, expired or foreign token, never an exception
export async function verifyAccessToken(token: string | undefined, secret: Uint8Array, now: Date = new Date()): Promise<AccessClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
      requiredClaims: ['sub', 'exp', 'sid', 'role'],
      currentDate: now
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string' || !isRole(payload.role)) return null;
    return { sub: payload.sub, sid: payload.sid, role: payload.role };
  } catch {
    return null;
  }
}
