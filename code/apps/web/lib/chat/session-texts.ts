// The in-process store of personal answer texts (architecture.md, Sections 4.2 and 7.5). An
// assistant message on the personal branch is persisted as a stub; its full text lives here, keyed
// by the `sid` claim of the session and the message id, until the session ends. A restart, a logout
// or the expiry of the session loses it, and the history then shows the stored placeholder. Nothing
// in it is written to the database, a file, a log or a backup. A deleted conversation takes the texts
// of its answers with it (forget, called by the conversation store). The store is kept on globalThis
// so that a reload in development does not drop it, as the Neptun link store is.

export interface SessionTextStore {
  put(sid: string, messageId: string, text: string, expiresAt: Date): void;
  // The text while the session lives; null once it is gone
  get(sid: string, messageId: string): string | null;
  // Logout: the texts of the session go with it
  clear(sid: string): void;
  // A deleted conversation: the texts of its messages go, in whichever session they live
  forget(messageIds: readonly string[]): void;
  // The number of live texts, for the health report
  size(): number;
}

interface Entry {
  text: string;
  expiresAt: number;
}

export function createSessionTextStore(now: () => Date = () => new Date()): SessionTextStore {
  const sessions = new Map<string, Map<string, Entry>>();

  const live = (sid: string): Map<string, Entry> | null => {
    const texts = sessions.get(sid);
    if (!texts) return null;
    const time = now().getTime();
    for (const [messageId, entry] of texts) if (entry.expiresAt <= time) texts.delete(messageId);
    if (texts.size === 0) {
      sessions.delete(sid);
      return null;
    }
    return texts;
  };

  return {
    put(sid, messageId, text, expiresAt) {
      if (expiresAt.getTime() <= now().getTime()) return;
      let texts = sessions.get(sid);
      if (!texts) sessions.set(sid, (texts = new Map()));
      texts.set(messageId, { text, expiresAt: expiresAt.getTime() });
    },
    get(sid, messageId) {
      return live(sid)?.get(messageId)?.text ?? null;
    },
    clear(sid) {
      sessions.delete(sid);
    },
    forget(messageIds) {
      for (const [sid, texts] of sessions) {
        for (const messageId of messageIds) texts.delete(messageId);
        if (texts.size === 0) sessions.delete(sid);
      }
    },
    size() {
      let count = 0;
      for (const sid of [...sessions.keys()]) count += live(sid)?.size ?? 0;
      return count;
    }
  };
}

const holder = globalThis as typeof globalThis & { ragSessionTexts?: SessionTextStore };

export function sessionTexts(): SessionTextStore {
  holder.ragSessionTexts ??= createSessionTextStore();
  return holder.ragSessionTexts;
}
