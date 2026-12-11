import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Role } from './roles.ts';

// Sessions with refresh-token rotation (architecture.md, Section 9). Login starts a session row
// whose id is the `sid`; the browser holds an opaque refresh token, of which the row keeps only the
// SHA-256. Every refresh replaces the token and keeps the previous hash, so that a replaced token
// presented again after the grace period ends the session (it can only be a copy). Logout revokes
// the row, so its refresh token is dead even though an access token lives out its 15 minutes.
//
// Reuse is detected across the whole family of a session, not one generation back only (audit
// round 2, D24). A refresh token names its session: "<sid>.<random>.<mac>", the MAC an HMAC of the
// first two parts under the signing secret. A token whose hash the row no longer holds, but whose
// MAC is valid, was issued for that session and replaced since: it can only be a copy, so the
// session, and with it every token of the family, is revoked. A token of the earlier form (a bare
// random string) is still accepted while its session lives.

export interface SessionUser {
  id: string;
  email: string;
  role: Role;
}

export interface StoredSession {
  id: string;
  refreshHash: string;
  previousHash: string | null;
  rotatedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  user: SessionUser;
}

export interface SessionStore {
  insert(data: { id: string; userId: string; refreshHash: string; expiresAt: Date; at: Date }): Promise<{ id: string }>;
  // The session whose current or previous refresh hash is the one given
  findByRefreshHash(hash: string): Promise<StoredSession | null>;
  // The session with this id, revoked or not
  findById(id: string): Promise<StoredSession | null>;
  // Replaces the refresh hash only if it is still `fromHash`; false if another request won the race
  rotate(id: string, fromHash: string, toHash: string, at: Date): Promise<boolean>;
  revoke(id: string, at: Date): Promise<void>;
}

export interface SessionTimes {
  sessionTtlSeconds: number;
  graceSeconds: number;
  // The signing secret of the application, which keys the MAC of the refresh tokens
  secret: Uint8Array;
}

export interface ActiveSession {
  sid: string;
  user: SessionUser;
  refreshToken: string;
  expiresAt: Date;
}

export type RefreshOutcome =
  | { kind: 'rotated'; session: ActiveSession }
  // A token replaced within the grace period: refused without ending the session
  | { kind: 'stale' }
  // Unknown, expired or revoked
  | { kind: 'invalid' }
  // A replaced token presented after the grace period: the session is revoked
  | { kind: 'reused' };

const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

function familyMac(secret: Uint8Array, sid: string, random: string): Buffer {
  return createHmac('sha256', secret).update(`refresh:${sid}.${random}`).digest().subarray(0, 16);
}

// A refresh token of the session `sid`
export function newRefreshToken(secret: Uint8Array, sid: string): string {
  const random = randomBytes(32).toString('base64url');
  return `${sid}.${random}.${familyMac(secret, sid, random).toString('base64url')}`;
}

// The session a refresh token was issued for, when its MAC is valid; null for any other value
export function tokenFamily(secret: Uint8Array, token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [sid, random, mac] = parts as [string, string, string];
  if (!SID.test(sid) || random.length < 32) return null;
  const given = Buffer.from(mac, 'base64url');
  const expected = familyMac(secret, sid, random);
  return given.length === expected.length && timingSafeEqual(given, expected) ? sid : null;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class SessionService {
  private readonly store: SessionStore;
  private readonly times: SessionTimes;
  private readonly now: () => Date;

  constructor(store: SessionStore, times: SessionTimes, now: () => Date = () => new Date()) {
    this.store = store;
    this.times = times;
    this.now = now;
  }

  async start(user: SessionUser): Promise<ActiveSession> {
    const at = this.now();
    const sid = randomUUID();
    const refreshToken = newRefreshToken(this.times.secret, sid);
    const expiresAt = new Date(at.getTime() + this.times.sessionTtlSeconds * 1000);
    const { id } = await this.store.insert({ id: sid, userId: user.id, refreshHash: hashToken(refreshToken), expiresAt, at });
    return { sid: id, user, refreshToken, expiresAt };
  }

  // A token of a session's family that the row no longer knows: the session is revoked and its id
  // returned; null when the token names no live session
  private async revokeFamily(refreshToken: string, at: Date): Promise<string | null> {
    const sid = tokenFamily(this.times.secret, refreshToken);
    if (!sid) return null;
    const row = await this.store.findById(sid);
    if (!row || row.revokedAt || row.expiresAt <= at) return null;
    await this.store.revoke(row.id, at);
    return row.id;
  }

  async refresh(refreshToken: string | undefined): Promise<RefreshOutcome> {
    if (!refreshToken) return { kind: 'invalid' };
    const at = this.now();
    const hash = hashToken(refreshToken);
    const row = await this.store.findByRefreshHash(hash);
    if (!row) {
      // An older token of a live session, more than one rotation back
      if (await this.revokeFamily(refreshToken, at)) return { kind: 'reused' };
      return { kind: 'invalid' };
    }
    if (row.revokedAt || row.expiresAt <= at) return { kind: 'invalid' };

    if (row.refreshHash !== hash) {
      const age = at.getTime() - row.rotatedAt.getTime();
      if (age <= this.times.graceSeconds * 1000) return { kind: 'stale' };
      await this.store.revoke(row.id, at);
      return { kind: 'reused' };
    }

    const next = newRefreshToken(this.times.secret, row.id);
    if (!(await this.store.rotate(row.id, hash, hashToken(next), at))) return { kind: 'stale' };
    // The session keeps its absolute end: rotation never extends it
    return { kind: 'rotated', session: { sid: row.id, user: row.user, refreshToken: next, expiresAt: row.expiresAt } };
  }

  // Logout: revokes the session of the token, whether current or just replaced, and returns its id
  // so that the in-process stores keyed by it (the Neptun link, the personal answer texts, the
  // profile context) can be cleared; null when no live session matched
  async end(refreshToken: string | undefined): Promise<string | null> {
    if (!refreshToken) return null;
    const row = await this.store.findByRefreshHash(hashToken(refreshToken));
    // Any token of the family names its session
    if (!row) return this.revokeFamily(refreshToken, this.now());
    if (row.revokedAt) return null;
    await this.store.revoke(row.id, this.now());
    return row.id;
  }
}
