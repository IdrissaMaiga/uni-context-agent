import type { NextRequest } from 'next/server';
import { ACCESS_COOKIE } from '../../../../lib/auth/cookies.ts';
import { csrfValid, readFields } from '../../../../lib/auth/server.ts';
import { verifyAccessToken } from '../../../../lib/auth/tokens.ts';
import { authConfig } from '../../../../lib/config.ts';
import { db } from '../../../../lib/db.ts';
import { postComplete, prismaCompletionStore } from '../../../../lib/profile/complete.ts';

// POST /api/profile/complete: the basic profile of an existing account (Section 8.5)
export function POST(request: NextRequest) {
  const config = authConfig();
  return postComplete(request, {
    claims: request => verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, config.secret),
    csrfValid,
    readFields,
    store: prismaCompletionStore(db()),
    config
  });
}
