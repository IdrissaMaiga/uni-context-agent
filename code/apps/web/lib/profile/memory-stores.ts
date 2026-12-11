import type { ModuleId } from '@rag/profile';
import type { KeptCredentialRecord, ModuleCredentialStore } from './credentials.ts';
import type { ModuleLinkRecord, ModuleLinkStore } from './links.ts';
import { DEFAULT_SETTINGS, type ProfileSettings, type SettingsStore } from './settings.ts';

// In-memory stores with the behaviour of the Prisma ones (Section 8.5), for the unit tests

export function memorySettingsStore(now: () => Date = () => new Date()) {
  const rows = new Map<string, ProfileSettings>();
  const store: SettingsStore = {
    async getOrCreate(userId) {
      let row = rows.get(userId);
      if (!row) {
        row = { userId, ...DEFAULT_SETTINGS, updatedAt: now() };
        rows.set(userId, row);
      }
      return { ...row };
    },
    async update(userId, expectedVersion, patch, at) {
      const row = rows.get(userId);
      if (!row || row.version !== expectedVersion) return null;
      const next: ProfileSettings = { ...row, ...patch, version: row.version + 1, updatedAt: at };
      rows.set(userId, next);
      return { ...next };
    }
  };
  return { store, rows };
}

export function memoryModuleLinkStore() {
  const rows = new Map<string, ModuleLinkRecord>();
  const keyOf = (userId: string, module: ModuleId) => `${userId}:${module}`;
  const store: ModuleLinkStore = {
    async list(userId) {
      return [...rows.entries()].filter(([key]) => key.startsWith(`${userId}:`)).map(([, row]) => ({ ...row, scopes: [...row.scopes] }));
    },
    async listActive() {
      return [...rows.entries()]
        .filter(([, row]) => row.status === 'active')
        .map(([key, row]) => ({ userId: key.slice(0, key.lastIndexOf(':')), module: row.module, linkedAt: row.linkedAt }));
    },
    async expire(userId, module, linkedAt) {
      const row = rows.get(keyOf(userId, module));
      if (!row || row.status !== 'active' || row.linkedAt.getTime() !== linkedAt.getTime()) return false;
      rows.set(keyOf(userId, module), { ...row, status: 'expired' });
      return true;
    },
    async upsert(userId, record) {
      rows.set(keyOf(userId, record.module), { ...record, scopes: [...record.scopes] });
    },
    async update(userId, module, patch) {
      const row = rows.get(keyOf(userId, module));
      if (row) rows.set(keyOf(userId, module), { ...row, ...patch });
    }
  };
  return { store, rows };
}

export function memoryModuleCredentialStore() {
  const rows = new Map<string, KeptCredentialRecord>();
  const keyOf = (userId: string, module: ModuleId) => `${userId}:${module}`;
  const store: ModuleCredentialStore = {
    async get(userId, module) {
      const row = rows.get(keyOf(userId, module));
      return row ? { ...row } : null;
    },
    async put(userId, module, sealed, at) {
      rows.set(keyOf(userId, module), { module, sealed, savedAt: at, lastUsedAt: null, lastOutcome: null, lastOutcomeAt: null });
    },
    async outcome(userId, module, outcome, at, clear) {
      const row = rows.get(keyOf(userId, module));
      if (!row) return;
      rows.set(keyOf(userId, module), { ...row, sealed: clear ? null : row.sealed, lastOutcome: outcome, lastOutcomeAt: at, lastUsedAt: outcome === 'linked' ? at : row.lastUsedAt });
    },
    async delete(userId, module) {
      rows.delete(keyOf(userId, module));
    }
  };
  return { store, rows };
}
