import { readProjectEnv } from '@rag/shared';
import { db } from '../db.ts';
import { createPublicApi, type PublicApi } from './api.ts';
import { loadPublicConfig } from './config.ts';
import { prismaCatalogue } from './prisma-catalogue.ts';
import { createPublicRetriever } from './retrieval.ts';

// The public API of the running application: the database catalogue, the production retrieval and
// the limits of the environment. One instance per process, kept on globalThis so that the limits
// and the cache survive the module reloads of development (Section 11: a single replica).

const holder = globalThis as typeof globalThis & { ragPublicApi?: PublicApi };

export function publicApi(): PublicApi {
  if (!holder.ragPublicApi) {
    const config = loadPublicConfig(readProjectEnv());
    holder.ragPublicApi = createPublicApi({
      retriever: createPublicRetriever(db, () => readProjectEnv()),
      catalogue: prismaCatalogue(db),
      ...config
    });
  }
  return holder.ragPublicApi;
}

// Empties the answer cache, when an administrator marks a source public or internal: the cache key
// follows the index generation, which such a change does not move
export function emptyPublicCache(): void {
  holder.ragPublicApi?.cache.clear();
}
