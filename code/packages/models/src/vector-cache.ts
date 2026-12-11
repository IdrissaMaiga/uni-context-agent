import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Content-addressed vector cache (architecture.md, Section 5.5): an unchanged text is never
// embedded twice under the same embedding configuration, and an evaluation build, once paid for,
// is never paid for again. The key covers everything that decides the vector: endpoint, pinned
// upstream provider, model id, revision, dimensions, the prefix and the hash of the text.

export interface CacheKeySettings {
  model: string;
  endpoint: string;
  provider: string;
  dimensions: number;
  revision?: string;
}

export interface VectorCache {
  keyOf(settings: CacheKeySettings, prefix: string, text: string): string;
  get(key: string): number[] | undefined;
  putMany(entries: ReadonlyArray<readonly [string, readonly number[]]>): void;
  readonly size: number;
}

export function vectorCacheKey(settings: CacheKeySettings, prefix: string, text: string): string {
  const textHash = createHash('sha256').update(text, 'utf8').digest('hex');
  const identity = [settings.endpoint, settings.provider, settings.model, settings.revision ?? '', settings.dimensions, prefix, textHash];
  return createHash('sha256').update(JSON.stringify(identity), 'utf8').digest('hex');
}

export function createMemoryVectorCache(): VectorCache {
  const entries = new Map<string, number[]>();
  return {
    keyOf: vectorCacheKey,
    get: key => entries.get(key),
    putMany(batch) {
      for (const [key, vector] of batch) entries.set(key, [...vector]);
    },
    get size() {
      return entries.size;
    }
  };
}

// code/packages/models/src -> code/.cache/embeddings (git-ignored with the rest of .cache), unless
// VECTOR_CACHE_DIR names another directory: the containers set it to the data volume
// (/data/files/.cache/embeddings, deploy/compose.yaml), so the cache outlives a redeploy. Built
// from the path of this file rather than with new URL('../../../.cache/embeddings/', import.meta.url),
// which bundlers (Next.js) turn into an asset reference, as in the configuration loader.
export function vectorCacheDir(env: Record<string, string | undefined> = process.env): string {
  const override = env.VECTOR_CACHE_DIR?.trim();
  return override ? resolve(override) + sep : resolve(dirname(fileURLToPath(import.meta.url)), '../../../.cache/embeddings') + sep;
}

export const VECTOR_CACHE_DIR = vectorCacheDir();

// Vectors are stored as float32, the precision of pgvector's vector type
export function encodeVector(vector: readonly number[]): string {
  return Buffer.from(new Float32Array(vector).buffer).toString('base64');
}

export function decodeVector(encoded: string): number[] {
  const bytes = Buffer.from(encoded, 'base64');
  return Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
}

// An append-only JSON Lines file, one {"k": key, "v": base64 float32} record per vector, read once
// on open. A batch is appended when it returns, so a crash loses at most the batch in flight, and a
// line cut off by a crash is skipped on the next open.
export function openFileVectorCache(file: string): VectorCache {
  const entries = new Map<string, number[]>();
  if (existsSync(file)) {
    const content = readFileSync(file, 'utf8');
    // A line cut off by a crash is closed, so the next record starts on a line of its own
    if (content.length > 0 && !content.endsWith('\n')) appendFileSync(file, '\n');
    for (const line of content.split('\n')) {
      if (!line.trim()) continue;
      try {
        const record = JSON.parse(line) as { k?: unknown; v?: unknown };
        if (typeof record.k === 'string' && typeof record.v === 'string') entries.set(record.k, decodeVector(record.v));
      } catch {
        // an incomplete last line
      }
    }
  } else {
    mkdirSync(dirname(file), { recursive: true });
  }
  return {
    keyOf: vectorCacheKey,
    get: key => entries.get(key),
    putMany(batch) {
      const fresh = batch.filter(([key]) => !entries.has(key));
      if (fresh.length === 0) return;
      appendFileSync(file, fresh.map(([k, v]) => JSON.stringify({ k, v: encodeVector(v) }) + '\n').join(''));
      // Kept as read back, so a vector served from memory equals one served after a restart
      for (const [key, vector] of fresh) entries.set(key, decodeVector(encodeVector(vector)));
    },
    get size() {
      return entries.size;
    }
  };
}
