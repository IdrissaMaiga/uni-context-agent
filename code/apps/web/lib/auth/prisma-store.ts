import type { Db } from '@rag/db';
import type { SessionStore, StoredSession } from './session.ts';

const SESSION_FIELDS = {
  id: true,
  refreshHash: true,
  previousHash: true,
  rotatedAt: true,
  expiresAt: true,
  revokedAt: true,
  user: { select: { id: true, email: true, role: true } }
} as const;

// The session store on the `Session` table (migration 20261013150000_sessions)
export function prismaSessionStore(db: Db): SessionStore {
  return {
    async insert({ id, userId, refreshHash, expiresAt, at }) {
      return db.session.create({ data: { id, userId, refreshHash, expiresAt, createdAt: at, rotatedAt: at }, select: { id: true } });
    },
    async findByRefreshHash(hash): Promise<StoredSession | null> {
      return db.session.findFirst({ where: { OR: [{ refreshHash: hash }, { previousHash: hash }] }, select: SESSION_FIELDS });
    },
    async findById(id): Promise<StoredSession | null> {
      return db.session.findUnique({ where: { id }, select: SESSION_FIELDS });
    },
    async rotate(id, fromHash, toHash, at) {
      const { count } = await db.session.updateMany({
        where: { id, refreshHash: fromHash, revokedAt: null },
        data: { refreshHash: toHash, previousHash: fromHash, rotatedAt: at }
      });
      return count === 1;
    },
    async revoke(id, at) {
      await db.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at } });
    }
  };
}
