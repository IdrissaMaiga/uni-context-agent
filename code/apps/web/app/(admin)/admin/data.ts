import { prismaAdminStore, type AdminStore } from '../../../lib/admin/store.ts';
import { csrfToken } from '../../../lib/auth/current.ts';
import { db } from '../../../lib/db.ts';

// What every admin page reads first: the store on the database, the CSRF token of its forms, and
// the first value of a query parameter

export type Search = Promise<Record<string, string | string[] | undefined>>;

export const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value) || undefined;

export async function adminContext(): Promise<{ store: AdminStore; csrf: string }> {
  return { store: prismaAdminStore(db()), csrf: await csrfToken() };
}

// The query values of a page as plain strings, for the pager and the forms
export function queryOf(params: Record<string, string | string[] | undefined>, keys: readonly string[]): Record<string, string | undefined> {
  return Object.fromEntries(keys.map(key => [key, first(params[key])]));
}
