import { randomUUID } from 'node:crypto';
import type { ProfileFieldsInput } from '../profile/fields.ts';
import type { AccountStore, StoredAccount } from './accounts.ts';
import type { SessionStore, SessionUser, StoredSession } from './session.ts';

// In-memory stores with the behaviour of the Prisma ones, for the unit tests

export function memoryAccountStore(initial: StoredAccount[] = []) {
  const accounts = new Map(initial.map(account => [account.email, account]));
  // The profile row created with each student account, by user id
  const profiles = new Map<string, ProfileFieldsInput & { confirmedAt: Date }>();
  const store: AccountStore = {
    async findByEmail(email) {
      return accounts.get(email) ?? null;
    },
    async createStudent({ email, passwordHash, profile, at }) {
      if (accounts.has(email)) return null;
      const account = { id: randomUUID(), email, role: 'student' as const, passwordHash };
      accounts.set(email, account);
      profiles.set(account.id, { ...profile, confirmedAt: at });
      return { id: account.id, email, role: account.role };
    }
  };
  return { store, accounts, profiles };
}

export function memorySessionStore(users: SessionUser[]) {
  const rows = new Map<string, Omit<StoredSession, 'user'> & { userId: string }>();
  const userById = new Map(users.map(user => [user.id, user]));
  const store: SessionStore = {
    async insert({ id, userId, refreshHash, expiresAt, at }) {
      rows.set(id, { id, userId, refreshHash, previousHash: null, rotatedAt: at, expiresAt, revokedAt: null });
      return { id };
    },
    async findByRefreshHash(hash) {
      for (const row of rows.values()) {
        if (row.refreshHash === hash || row.previousHash === hash) {
          const { userId, ...rest } = row;
          return { ...rest, user: userById.get(userId)! };
        }
      }
      return null;
    },
    async findById(id) {
      const row = rows.get(id);
      if (!row) return null;
      const { userId, ...rest } = row;
      return { ...rest, user: userById.get(userId)! };
    },
    async rotate(id, fromHash, toHash, at) {
      const row = rows.get(id);
      if (!row || row.refreshHash !== fromHash || row.revokedAt) return false;
      Object.assign(row, { refreshHash: toHash, previousHash: fromHash, rotatedAt: at });
      return true;
    },
    async revoke(id, at) {
      const row = rows.get(id);
      if (row && !row.revokedAt) row.revokedAt = at;
    }
  };
  return { store, rows };
}
