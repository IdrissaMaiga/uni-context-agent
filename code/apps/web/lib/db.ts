import { createDb, type Db } from '@rag/db';

// One Prisma client per process. In development the module is reloaded on every change, so the
// client is kept on globalThis instead of opening a new connection pool each time.
const holder = globalThis as typeof globalThis & { ragDb?: Db };

export function db(): Db {
  holder.ragDb ??= createDb();
  return holder.ragDb;
}
