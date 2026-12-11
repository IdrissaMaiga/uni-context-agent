import { loadTokeniser } from '@rag/ingestion/tokeniser';
import type { SpanTokeniser } from '@rag/retrieval';
import { createLogger } from './log.ts';

// The pinned XLM-R tokeniser that cuts each chunk to the reranker's document limit (architecture.md,
// Section 6.3), as the evaluation does, for the chat and the public API. It is loaded once per
// process from the tokeniser cache, which TOKENISER_CACHE_DIR places on the data volume in the
// container (deploy/compose.yaml), and fetched from the pinned Hub revision only when the file is
// missing there, the download limited to 20 s. A tokeniser that cannot be loaded does not stop
// retrieval: the reranker then reads whole chunks, as it did before the tokeniser was added, a
// warning is logged, and the load is tried again at most once every five minutes, in the
// background, not on every request. It is asked for only while reranking is on. Kept on
// globalThis, so that the chat and the public API share one copy whichever copy of this module the
// bundler gives them.

export const RERANK_TOKENISER_RETRY_MS = 5 * 60_000;

export interface RerankTokeniserSource {
  // The tokeniser, waiting for a load that is due or running; undefined while it cannot be loaded
  wait(): Promise<SpanTokeniser | undefined>;
  // The tokeniser if it is loaded, without waiting; starts a load in the background when one is due
  loaded(): SpanTokeniser | undefined;
}

export interface RerankTokeniserOptions {
  now?: () => number;
  retryAfterMs?: number;
  warn?: (error: Error) => void;
}

const warnUnavailable = (error: Error) =>
  createLogger().warn('rerank_tokeniser_unavailable', { error: error.message, retryAfterSeconds: RERANK_TOKENISER_RETRY_MS / 1000, effect: 'the reranker reads whole chunks' });

export function createRerankTokeniserSource(load: () => Promise<SpanTokeniser>, options: RerankTokeniserOptions = {}): RerankTokeniserSource {
  const now = options.now ?? Date.now;
  const retryAfterMs = options.retryAfterMs ?? RERANK_TOKENISER_RETRY_MS;
  const warn = options.warn ?? warnUnavailable;
  let tokeniser: SpanTokeniser | undefined;
  let loading: Promise<SpanTokeniser | undefined> | undefined;
  let failedAt: number | undefined;

  // The running load, a new one when none runs and the last failure is old enough, or undefined
  function start(): Promise<SpanTokeniser | undefined> | undefined {
    if (tokeniser) return Promise.resolve(tokeniser);
    if (loading) return loading;
    if (failedAt !== undefined && now() - failedAt < retryAfterMs) return undefined;
    loading = load().then(
      loadedTokeniser => {
        tokeniser = loadedTokeniser;
        failedAt = undefined;
        loading = undefined;
        return loadedTokeniser;
      },
      (error: unknown) => {
        failedAt = now();
        loading = undefined;
        warn(error instanceof Error ? error : new Error(String(error)));
        return undefined;
      }
    );
    return loading;
  }

  return {
    async wait() {
      return (await start()) ?? undefined;
    },
    loaded() {
      if (tokeniser) return tokeniser;
      void start();
      return undefined;
    }
  };
}

const holder = globalThis as typeof globalThis & { ragRerankTokeniserSource?: RerankTokeniserSource };

export function rerankTokeniser(): RerankTokeniserSource {
  holder.ragRerankTokeniserSource ??= createRerankTokeniserSource(() => loadTokeniser());
  return holder.ragRerankTokeniserSource;
}
