import type { ToolSet } from 'ai';
import { profileBlock, type ProfileBlock, type SettingsValues } from './block.ts';
import type { ContextStore, StoredResult } from './context.ts';
import { FACT_KEYS, type Fact, type FactKey, type FactOf } from './facts.ts';
import type { ModuleFactAccess, ProfileModule, Scope, ToolCallTrace } from './module.ts';
import type { ModuleRegistry } from './registry.ts';

// The session's profile context over the store and the registry (architecture.md, Section 8.5).
// It fills the context when a module is linked and when the student asks, answers a fact from the
// store while the fact is fresh, and reads it again through its module when it is missing or older
// than its time to live. A module whose link has ended loses its facts. It hands the modules' tools
// the session's stored result sets, so that a tool answers a call from a fresh one without the
// module (Section 7.4), and it refreshes the stale facts of a session once, in the background of a
// chat request, without making the request wait.

export interface FillOptions {
  // The end of the assistant session; the link's own cap when omitted
  expiresAt?: Date | undefined;
}

export interface ProfileContext {
  // Reads every fact of the module's granted scopes and stores them
  fill(sid: string, module: ProfileModule, options?: FillOptions): Promise<Fact[]>;
  // A fresh fact: from the store, or read again through a linked module that provides it
  fact<K extends FactKey>(sid: string, key: K): Promise<FactOf<K> | null>;
  // Every stored fact of the session, fresh or stale
  facts(sid: string): Fact[];
  // The tool definitions of the session's linked modules, answering from the session's context
  tools(sid: string, options?: { onCall?: ((call: ToolCallTrace) => void) | undefined }): ToolSet;
  // Reads again, through their modules, the stored facts of the granted scopes that are stale;
  // one refresh per session at a time, a second call joins the running one. It never rejects: a
  // module that fails keeps its stale facts, a module whose link ended loses them
  refreshStale(sid: string): Promise<Fact[]>;
  clear(sid: string): void;
}

export function createProfileContext(store: ContextStore, registry: ModuleRegistry): ProfileContext {
  const scopesFor = (module: ProfileModule, key: FactKey, granted: readonly Scope[]): Scope[] =>
    granted.filter(scope => module.facts[scope]?.includes(key));

  // The session's context as one module sees it. Nothing is kept once the module's link has ended,
  // and the session's end caps every entry.
  const access = (sid: string, module: ProfileModule): ModuleFactAccess => ({
    result: key => store.result(sid, module.id, key)?.rows ?? null,
    record(key, rows, ttlMs, fetchedAt) {
      const state = module.linked(sid);
      if (state) store.putResult(sid, { key, rows, source: module.id, fetchedAt, ttlMs }, { expiresAt: state.expiresAt });
    },
    update(facts) {
      const state = module.linked(sid);
      if (state) store.put(sid, facts, { expiresAt: state.expiresAt });
    }
  });

  const fill = async (sid: string, module: ProfileModule, options: FillOptions = {}): Promise<Fact[]> => {
    const state = module.linked(sid);
    if (!state) return [];
    // The result sets of the refresh are held back until the earlier link's entries are gone
    const results: StoredResult[] = [];
    const facts = await module.refresh(sid, state.scopes, {
      result: () => null,
      record: (key, rows, ttlMs, fetchedAt) => void results.push({ key, rows, source: module.id, fetchedAt, ttlMs }),
      update: () => undefined
    });
    // A link that ended while the refresh ran (an unlink, a logout) keeps nothing of it
    if (!module.linked(sid)) return [];
    // The facts of the module's earlier link go first: a new link with fewer scopes leaves nothing
    // of a scope the student no longer grants
    store.forget(sid, module.id);
    const expiresAt = options.expiresAt ?? state.expiresAt;
    store.put(sid, facts, { expiresAt });
    for (const result of results) store.putResult(sid, result, { expiresAt });
    return facts;
  };

  const running = new Map<string, Promise<Fact[]>>();

  const refreshStale = async (sid: string): Promise<Fact[]> => {
    const read: Fact[] = [];
    for (const module of registry.linked(sid)) {
      const state = module.linked(sid);
      if (!state) continue;
      // Only facts the session holds: a fact the student had forgotten waits for a tool or the page
      const stale = new Set(FACT_KEYS.filter(key => store.stored(sid, key) !== null && !store.fact(sid, key)));
      const scopes = state.scopes.filter(scope => module.facts[scope]?.some(key => stale.has(key)));
      if (scopes.length === 0) continue;
      try {
        const facts = await module.refresh(sid, scopes, access(sid, module));
        if (module.linked(sid)) {
          store.put(sid, facts, { expiresAt: state.expiresAt });
          read.push(...facts);
        }
      } catch {
        if (!module.linked(sid)) store.forget(sid, module.id);
      }
    }
    return read;
  };

  return {
    fill,

    async fact(sid, key) {
      const fresh = store.fact(sid, key);
      if (fresh) return fresh;

      const stored = store.stored(sid, key);
      const candidates = stored ? [registry.get(stored.source)] : registry.linked(sid);
      for (const module of candidates) {
        const state = module?.linked(sid);
        if (!module || !state) continue;
        const scopes = scopesFor(module, key, state.scopes);
        if (scopes.length === 0) continue;
        try {
          store.put(sid, await module.refresh(sid, scopes, access(sid, module)), { expiresAt: state.expiresAt });
        } catch {
          // The link ended between the check and the read: its facts go with it
          if (!module.linked(sid)) store.forget(sid, module.id);
          continue;
        }
        const read = store.fact(sid, key);
        if (read) return read;
      }
      return null;
    },

    facts(sid) {
      // The facts of a module end with its link, even when nothing observed the link's end
      for (const module of registry.list()) if (!module.linked(sid)) store.forget(sid, module.id);
      return store.get(sid);
    },

    tools(sid, options = {}) {
      const { onCall } = options;
      return Object.assign({}, ...registry.linked(sid).map(module => module.tools(sid, { facts: access(sid, module), onCall }))) as ToolSet;
    },

    refreshStale(sid) {
      const current = running.get(sid);
      if (current) return current;
      const started = refreshStale(sid)
        .catch(() => [])
        .finally(() => running.delete(sid));
      running.set(sid, started);
      return started;
    },
    clear: sid => store.clear(sid)
  };
}

// The profile block of a chat request (Sections 7.2 and 8.5). The answer never waits for the port
// here: a stale current term is served at once, marked with the time it was read, and read again in
// the background, joining a refresh that is already running; a session without a stored term gets
// none. The background refresh is returned for the tests and is never awaited by the chat.
export function promptProfileBlock(context: ProfileContext, sid: string, settings: SettingsValues, now: Date = new Date()): { block: ProfileBlock; refresh: Promise<Fact[]> | null } {
  const block = profileBlock(settings, context.facts(sid), now);
  return { block, refresh: block.currentTermStale ? context.refreshStale(sid) : null };
}
