import { db } from '../db.ts';
import type { DiscoveryRouteDependencies } from './discovery-handlers.ts';
import { prismaDiscoveryStore } from './discovery-store.ts';
import { adminRouteDependencies } from './server.ts';

// The production wiring of the discovery routes (architecture.md, Section 5.1): the session, the
// CSRF check and the URL guard of the other administrator routes, the admin store that creates an
// accepted source, and the discovery store on the database

export function discoveryRouteDependencies(): DiscoveryRouteDependencies {
  const admin = adminRouteDependencies();
  return { claims: admin.claims, csrfValid: admin.csrfValid, sessionRole: admin.sessionRole, checkUrl: admin.checkUrl, admin: admin.store, discovery: prismaDiscoveryStore(db()) };
}
