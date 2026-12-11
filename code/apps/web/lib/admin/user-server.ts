import type { NextRequest } from 'next/server';
import { ACCESS_COOKIE } from '../auth/cookies.ts';
import { forgetSession } from '../auth/end-session.ts';
import { hashPassword } from '../auth/password.ts';
import { csrfValid, sessionRole } from '../auth/server.ts';
import { verifyAccessToken } from '../auth/tokens.ts';
import { authConfig } from '../config.ts';
import { db } from '../db.ts';
import { prismaUserStore, type UserRouteDependencies } from './users.ts';

// The production wiring of the account routes of the admin area (architecture.md, Section 3.2):
// the session and CSRF check of the other administrator routes, the account store on the database,
// the password hash, and what logout drops for every session an action ends
export function userRouteDependencies(): UserRouteDependencies {
  return {
    claims: (request: NextRequest) => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret),
    csrfValid,
    sessionRole,
    users: prismaUserStore(db()),
    hashPassword,
    forgetSession
  };
}
