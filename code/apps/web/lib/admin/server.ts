import type { NextRequest } from 'next/server';
import { readProjectEnv } from '@rag/shared';
import { assertFetchable, dnsResolver, parseAllowedHosts } from '@rag/shared/url-guard';
import { ACCESS_COOKIE } from '../auth/cookies.ts';
import { csrfValid, sessionRole } from '../auth/server.ts';
import { verifyAccessToken } from '../auth/tokens.ts';
import { authConfig } from '../config.ts';
import { db } from '../db.ts';
import { loadPublicConfig } from '../public/config.ts';
import { emptyPublicCache } from '../public/server.ts';
import type { AdminRouteDependencies } from './handlers.ts';
import { detectLinkType } from './link-type.ts';
import { prismaRatingStore, type RatingRouteDependencies } from './ratings.ts';
import { prismaSourceDeletionStore, type SourceDeletionDependencies } from './source-deletion.ts';
import { prismaAdminStore } from './store.ts';

// The production wiring of the administrator routes (architecture.md, Section 3.2): the session
// from the access cookie, the CSRF check of the authentication routes, the URL guard of the fetcher
// with the allow-list of FETCH_ALLOWED_HOSTS and the system resolver, and the store on the database

export async function checkSourceUrl(url: string, allowedHosts: readonly string[] = parseAllowedHosts(readProjectEnv().FETCH_ALLOWED_HOSTS)): Promise<string | null> {
  try {
    await assertFetchable(new URL(url), { allowedHosts, resolve: dnsResolver });
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

export function adminRouteDependencies(): AdminRouteDependencies {
  return {
    claims: (request: NextRequest) => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret),
    csrfValid,
    sessionRole,
    checkUrl: url => checkSourceUrl(url),
    store: prismaAdminStore(db()),
    filesDir: readProjectEnv().FILES_DIR || null,
    detectLink: url => detectLinkType(url, { allowedHosts: parseAllowedHosts(readProjectEnv().FETCH_ALLOWED_HOSTS), resolve: dnsResolver, contact: process.env.FETCH_CONTACT || undefined }),
    publicBaseUrl: loadPublicConfig(readProjectEnv()).baseUrl
  };
}

// The deletion of a source: the same session, role and CSRF check, the data volume, and its store
export function sourceDeletionDependencies(): SourceDeletionDependencies {
  return {
    claims: (request: NextRequest) => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret),
    csrfValid,
    sessionRole,
    filesDir: readProjectEnv().FILES_DIR || null,
    deletion: prismaSourceDeletionStore(db()),
    afterDeletion: emptyPublicCache
  };
}

// The ratings: the session check and the rating store
export function ratingRouteDependencies(): RatingRouteDependencies {
  return {
    claims: (request: NextRequest) => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret),
    ratings: prismaRatingStore(db())
  };
}
