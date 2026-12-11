import type { ModuleId } from '@rag/profile';

// The kept credentials of a linked module under the account (architecture.md, Section 8.2, the kept
// link; the table ModuleCredential of Section 4.2): the sealed text of credential-crypto.ts, when it
// was saved, when it last linked, and the outcome of the last attempt with it. The sealed text is
// null once Neptun refused the credentials, so that nothing retries a password that is no longer
// valid; the row then says so on the profile page until the student links again.

export type KeptOutcome = 'linked' | 'refused' | 'two_factor_required' | 'captcha_required' | 'failed';

export interface KeptCredentialRecord {
  module: ModuleId;
  sealed: string | null;
  savedAt: Date;
  lastUsedAt: Date | null;
  lastOutcome: KeptOutcome | null;
  lastOutcomeAt: Date | null;
}

export interface ModuleCredentialStore {
  get(userId: string, module: ModuleId): Promise<KeptCredentialRecord | null>;
  // Keeps a new sealed text; an earlier row of the module is replaced and its outcome cleared
  put(userId: string, module: ModuleId, sealed: string, at: Date): Promise<void>;
  // Records the outcome of an attempt with the kept credentials; `clear` drops the sealed text
  outcome(userId: string, module: ModuleId, outcome: KeptOutcome, at: Date, clear: boolean): Promise<void>;
  delete(userId: string, module: ModuleId): Promise<void>;
}
