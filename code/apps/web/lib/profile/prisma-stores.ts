import type { Db } from '@rag/db';
import { isScope, type ModuleId } from '@rag/profile';
import type { KeptOutcome, ModuleCredentialStore } from './credentials.ts';
import type { ModuleLinkStore } from './links.ts';
import type { SettingsStore } from './settings.ts';

// The settings store on the StudentProfile table and the link store on the ModuleLink table
// (architecture.md, Section 4.2), and the end of a session from its row

// The name lives on the User row but shares the version of the profile row: an edit of the name
// moves the version on in the same transaction, under the same If-Match check.
export function prismaSettingsStore(db: Db): SettingsStore {
  const withName = { user: { select: { name: true } } } as const;
  // A read that races the deletion of the account (Section 4.4) can find the profile row and no
  // longer its user: the name is then simply absent
  const flatten = <T extends { user: { name: string | null } | null }>({ user, ...row }: T): Omit<T, 'user'> & { name: string | null } => ({ ...row, name: user?.name ?? null });
  return {
    async getOrCreate(userId) {
      return flatten(await db.studentProfile.upsert({ where: { userId }, create: { userId }, update: {}, include: withName }));
    },
    async update(userId, expectedVersion, patch, at) {
      const { name, ...settings } = patch;
      return db.$transaction(async tx => {
        const { count } = await tx.studentProfile.updateMany({
          where: { userId, version: expectedVersion },
          data: { ...settings, version: { increment: 1 }, updatedAt: at }
        });
        if (count !== 1) return null;
        if (name !== undefined) await tx.user.update({ where: { id: userId }, data: { name } });
        return flatten(await tx.studentProfile.findUniqueOrThrow({ where: { userId }, include: withName }));
      });
    }
  };
}

export function prismaModuleLinkStore(db: Db): ModuleLinkStore {
  return {
    async list(userId) {
      const rows = await db.moduleLink.findMany({
        where: { userId },
        select: { module: true, status: true, scopes: true, linkedAt: true, lastRefreshedAt: true, expiresAt: true }
      });
      return rows.map(row => ({ ...row, module: row.module as ModuleId, scopes: row.scopes.filter(isScope) }));
    },
    async listActive() {
      const rows = await db.moduleLink.findMany({ where: { status: 'active' }, select: { userId: true, module: true, linkedAt: true } });
      return rows.map(row => ({ ...row, module: row.module as ModuleId }));
    },
    async expire(userId, module, linkedAt) {
      const { count } = await db.moduleLink.updateMany({ where: { userId, module, status: 'active', linkedAt }, data: { status: 'expired' } });
      return count === 1;
    },
    async upsert(userId, record) {
      await db.moduleLink.upsert({
        where: { userId_module: { userId, module: record.module } },
        create: { userId, ...record },
        update: { ...record }
      });
    },
    async update(userId, module, patch) {
      await db.moduleLink.updateMany({ where: { userId, module }, data: patch });
    }
  };
}

// The absolute end of a live session, the hard cap of a module link; null when the session is
// unknown, revoked or over
export async function sessionEnd(db: Db, sid: string, now: Date = new Date()): Promise<Date | null> {
  const row = await db.session.findUnique({ where: { id: sid }, select: { expiresAt: true, revokedAt: true } });
  return row && !row.revokedAt && row.expiresAt > now ? row.expiresAt : null;
}

// The kept credentials of a module on the ModuleCredential table (Section 8.2, the kept link): the
// sealed text and the outcome of the last attempt with it; the password never appears in clear here
export function prismaModuleCredentialStore(db: Db): ModuleCredentialStore {
  return {
    async get(userId, module) {
      const row = await db.moduleCredential.findUnique({ where: { userId_module: { userId, module } } });
      return row
        ? { module: row.module as ModuleId, sealed: row.ciphertext, savedAt: row.savedAt, lastUsedAt: row.lastUsedAt, lastOutcome: row.lastOutcome as KeptOutcome | null, lastOutcomeAt: row.lastOutcomeAt }
        : null;
    },
    async put(userId, module, sealed, at) {
      await db.moduleCredential.upsert({
        where: { userId_module: { userId, module } },
        create: { userId, module, ciphertext: sealed, savedAt: at },
        update: { ciphertext: sealed, savedAt: at, lastUsedAt: null, lastOutcome: null, lastOutcomeAt: null }
      });
    },
    async outcome(userId, module, outcome, at, clear) {
      await db.moduleCredential.updateMany({
        where: { userId, module },
        data: { lastOutcome: outcome, lastOutcomeAt: at, ...(outcome === 'linked' && { lastUsedAt: at }), ...(clear && { ciphertext: null }) }
      });
    },
    async delete(userId, module) {
      await db.moduleCredential.deleteMany({ where: { userId, module } });
    }
  };
}
