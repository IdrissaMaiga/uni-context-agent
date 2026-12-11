// The answer cache of the public API (architecture.md, Section 6.6): identical requests are
// answered from memory for ten minutes. Every entry belongs to one index generation; the first
// request that sees another generation empties the cache, so a new document version is never
// hidden behind an old answer.

export const CACHE_TTL_SECONDS = 600;

export interface GenerationCache<T> {
  get(key: string, generation: string): T | undefined;
  set(key: string, generation: string, value: T): void;
  size(): number;
  clear(): void;
}

export function createGenerationCache<T>(options: { ttlSeconds?: number; maxEntries?: number; now?: () => number } = {}): GenerationCache<T> {
  const ttlMs = (options.ttlSeconds ?? CACHE_TTL_SECONDS) * 1000;
  const maxEntries = options.maxEntries ?? 500;
  const now = options.now ?? Date.now;
  // A Map keeps insertion order, so the first key is the oldest entry
  const entries = new Map<string, { value: T; expires: number }>();
  let current: string | null = null;

  const follow = (generation: string) => {
    if (generation !== current) {
      entries.clear();
      current = generation;
    }
  };

  return {
    get(key, generation) {
      follow(generation);
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expires <= now()) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, generation, value) {
      follow(generation);
      entries.delete(key);
      entries.set(key, { value, expires: now() + ttlMs });
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    },
    size: () => entries.size,
    clear: () => entries.clear()
  };
}
