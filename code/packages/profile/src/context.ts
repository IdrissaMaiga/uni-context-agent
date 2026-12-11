import { isFresh, type Fact, type FactKey, type FactOf } from './facts.ts';
import type { ModuleId } from './module.ts';

// The in-process store of the session's profile context (architecture.md, Section 8.5): the facts
// of a session, keyed by the `sid` claim like the link store of Section 8.2. An entry ends with the
// assistant session (the expiry given at put), at unlink, at logout or on request; a restart loses
// every entry. Nothing in it is written to the database, a file, a log or a backup, and it holds no
// credential and no token: the Neptun link stays in the link store of the neptun package. Beside the
// facts it keeps the minimised result sets of the module tools (Section 7.4), keyed by the call, so
// that the same call within its freshness window is answered without the module; they share the
// facts' life and end with them.

export interface ContextStoreOptions {
  now?: () => Date;
}

// The minimised rows of one tool call of a module, kept for its time to live
export interface StoredResult {
  // The call: the tool and its arguments in canonical form
  key: string;
  rows: readonly unknown[];
  source: ModuleId;
  fetchedAt: Date;
  ttlMs: number;
}

export interface PutOptions {
  // The end of the assistant session; a put without it keeps the cap the entry already has
  expiresAt?: Date | undefined;
}

export interface ContextStore {
  // Adds or replaces the facts by key
  put(sid: string, facts: readonly Fact[], options?: PutOptions): void;
  // Every fact of a live entry, fresh or stale, for the profile page
  get(sid: string): Fact[];
  // A fact that is still within its time to live; null when missing or stale
  fact<K extends FactKey>(sid: string, key: K): FactOf<K> | null;
  // The stored fact whatever its age; null when missing
  stored<K extends FactKey>(sid: string, key: K): FactOf<K> | null;
  // Adds or replaces the result set of a call
  putResult(sid: string, result: StoredResult, options?: PutOptions): void;
  // The result set of a module's call while it is within its time to live; null when missing or stale
  result(sid: string, source: ModuleId, key: string): StoredResult | null;
  // Drops the facts and the result sets of one module, when its link has ended
  forget(sid: string, source: ModuleId): void;
  clear(sid: string): void;
  // The number of sessions with facts, for the health route
  size(): number;
}

interface Entry {
  facts: Map<FactKey, Fact>;
  // Keyed by the module and the call
  results: Map<string, StoredResult>;
  capAt: number | null;
}

const resultKey = (source: ModuleId, key: string): string => `${source}:${key}`;

export function createContextStore(options: ContextStoreOptions = {}): ContextStore {
  const now = options.now ?? (() => new Date());
  const entries = new Map<string, Entry>();

  const live = (sid: string): Entry | null => {
    const entry = entries.get(sid);
    if (!entry) return null;
    if (entry.capAt !== null && entry.capAt <= now().getTime()) {
      entries.delete(sid);
      return null;
    }
    return entry;
  };

  const open = (sid: string): Entry => live(sid) ?? { facts: new Map<FactKey, Fact>(), results: new Map<string, StoredResult>(), capAt: null };

  const lookup = <K extends FactKey>(sid: string, key: K): FactOf<K> | null => {
    const fact = live(sid)?.facts.get(key);
    return fact && fact.key === key ? (fact as FactOf<K>) : null;
  };

  return {
    put(sid, facts, putOptions = {}) {
      const entry = open(sid);
      for (const fact of facts) entry.facts.set(fact.key, fact);
      if (putOptions.expiresAt) entry.capAt = putOptions.expiresAt.getTime();
      entries.set(sid, entry);
    },
    putResult(sid, result, putOptions = {}) {
      const entry = open(sid);
      entry.results.set(resultKey(result.source, result.key), result);
      if (putOptions.expiresAt) entry.capAt = putOptions.expiresAt.getTime();
      entries.set(sid, entry);
    },
    result(sid, source, key) {
      const result = live(sid)?.results.get(resultKey(source, key));
      return result && isFresh(result, now()) ? result : null;
    },
    get(sid) {
      return [...(live(sid)?.facts.values() ?? [])];
    },
    fact(sid, key) {
      const fact = lookup(sid, key);
      return fact && isFresh(fact, now()) ? fact : null;
    },
    stored(sid, key) {
      return lookup(sid, key);
    },
    forget(sid, source) {
      const entry = live(sid);
      if (!entry) return;
      for (const [key, fact] of entry.facts) if (fact.source === source) entry.facts.delete(key);
      for (const [key, result] of entry.results) if (result.source === source) entry.results.delete(key);
      if (entry.facts.size === 0 && entry.results.size === 0) entries.delete(sid);
    },
    clear(sid) {
      entries.delete(sid);
    },
    size() {
      for (const sid of [...entries.keys()]) live(sid);
      return entries.size;
    }
  };
}
