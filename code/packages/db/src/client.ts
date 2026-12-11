import { PrismaPg } from '@prisma/adapter-pg';
import { loadDatabaseUrl } from '@rag/shared';
import { PrismaClient } from '../generated/client.ts';

// Prisma 7 needs a driver adapter; node-postgres is the one for PostgreSQL (architecture.md,
// Section 3.4). The connection string comes from DATABASE_URL in code/.env unless given.
// Interactive transactions wait longer than Prisma's two-second default to start, because through
// the tunnel a busy laptop can take longer than that to get a connection (storage test, 19 Oct)
export const TRANSACTION_OPTIONS = { maxWait: 30_000, timeout: 120_000 } as const;

export function createDb(url: string = loadDatabaseUrl()): PrismaClient {
  const adapter = new PrismaPg({ connectionString: url });
  return new PrismaClient({ adapter, transactionOptions: TRANSACTION_OPTIONS });
}

export type Db = PrismaClient;
