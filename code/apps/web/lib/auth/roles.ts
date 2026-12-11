import type { Role } from '@rag/db';

// The two roles of Section 9; the type is the enumeration of the Prisma schema
export type { Role };

export const ROLES = ['student', 'administrator'] as const satisfies readonly Role[];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
