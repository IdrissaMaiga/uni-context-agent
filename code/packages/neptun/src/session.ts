import type { NeptunLink, NeptunPort } from './port.ts';

// The in-process link store (architecture.md, Section 8.2, step 4): the Neptun link of a session,
// keyed by the `sid` claim of the assistant session, which survives the rotation of the access
// token. An entry lives as long as its token and never longer than the assistant session. Nothing in
// it is written to the database, a file, a log or a backup; a restart loses every link.

export interface LinkStoreOptions {
  now?: () => Date;
  // Renew a token this long before it expires (default 2 minutes)
  renewBeforeMs?: number;
}

interface Entry {
  link: NeptunLink;
  // The end of the assistant session: the hard cap of the link
  capAt: number;
}

export interface LinkStore {
  put(sid: string, link: NeptunLink, sessionExpiresAt: Date): void;
  // The live link of the session, or null when there is none or it has expired
  get(sid: string): NeptunLink | null;
  // The live link, renewed through the port when it is close to expiry; a rejected renewal ends
  // the link, because the password is not kept. Concurrent calls for one session share a single
  // renewal, since the port invalidates the old token when it issues the new one
  fresh(sid: string, port: NeptunPort): Promise<NeptunLink | null>;
  // How long before its expiry a token is renewed
  readonly renewBeforeMs: number;
  remove(sid: string): NeptunLink | null;
  // Reported by GET /api/health, so that lost links are visible
  size(): number;
}

export function createLinkStore(options: LinkStoreOptions = {}): LinkStore {
  const now = options.now ?? (() => new Date());
  const renewBefore = options.renewBeforeMs ?? 2 * 60_000;
  const entries = new Map<string, Entry>();
  const renewing = new Map<string, Promise<NeptunLink | null>>();

  const live = (sid: string): Entry | null => {
    const entry = entries.get(sid);
    if (!entry) return null;
    const time = now().getTime();
    if (entry.link.expiresAt.getTime() <= time || entry.capAt <= time) {
      entries.delete(sid);
      return null;
    }
    return entry;
  };

  return {
    put(sid, link, sessionExpiresAt) {
      entries.set(sid, { link, capAt: sessionExpiresAt.getTime() });
    },
    get(sid) {
      return live(sid)?.link ?? null;
    },
    renewBeforeMs: renewBefore,
    fresh(sid, port) {
      const pending = renewing.get(sid);
      if (pending) return pending;
      const entry = live(sid);
      if (!entry) return Promise.resolve(null);
      if (entry.link.expiresAt.getTime() - now().getTime() > renewBefore) return Promise.resolve(entry.link);
      const renewal = (async () => {
        try {
          const renewed = await port.renew(entry.link);
          // A link removed or replaced while the renewal ran is not brought back, and the token
          // issued for it is logged out
          if (entries.get(sid) !== entry) {
            void port.logout(renewed).catch(() => undefined);
            return entries.get(sid)?.link ?? null;
          }
          entries.set(sid, { link: renewed, capAt: entry.capAt });
          return renewed;
        } catch {
          if (entries.get(sid) === entry) entries.delete(sid);
          return null;
        } finally {
          renewing.delete(sid);
        }
      })();
      renewing.set(sid, renewal);
      return renewal;
    },
    remove(sid) {
      const link = entries.get(sid)?.link ?? null;
      entries.delete(sid);
      return link;
    },
    size() {
      return entries.size;
    }
  };
}

// The secrets of a link that no model request may carry (Section 7.7): the token and the cookies
// anywhere, the Neptun code as a word
export function linkSecrets(link: NeptunLink | null): { tokens: string[]; identifiers: string[] } {
  if (!link) return { tokens: [], identifiers: [] };
  return { tokens: [link.token, ...link.cookies], identifiers: [link.neptunCode] };
}
