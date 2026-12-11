import type { ModuleId, Scope } from '@rag/profile';

// The state of a linked module under the account (architecture.md, Section 4.2, ModuleLink): the
// module, its status, the scopes the student granted and the times. It never holds a credential or
// a token; those stay in process memory (Section 8.2).

export type LinkStatus = 'active' | 'expired' | 'unlinked';

export interface ModuleLinkRecord {
  module: ModuleId;
  status: LinkStatus;
  scopes: Scope[];
  linkedAt: Date;
  lastRefreshedAt: Date | null;
  expiresAt: Date | null;
}

// An active row as the sweep sees it: the account, the module and the time of the link
export interface ActiveLinkRow {
  userId: string;
  module: ModuleId;
  linkedAt: Date;
}

export interface ModuleLinkStore {
  list(userId: string): Promise<ModuleLinkRecord[]>;
  // Every row that says active, of every account, for the sweep of ended links
  listActive(): Promise<ActiveLinkRow[]>;
  // Marks the row expired while it is still the active row of the link made at linkedAt; false when
  // the row moved on (unlinked, or linked again in the meantime)
  expire(userId: string, module: ModuleId, linkedAt: Date): Promise<boolean>;
  upsert(userId: string, record: ModuleLinkRecord): Promise<void>;
  // Changes the status or the refresh time of an existing row; nothing happens without one
  update(userId: string, module: ModuleId, patch: Partial<Pick<ModuleLinkRecord, 'status' | 'lastRefreshedAt'>>): Promise<void>;
}
