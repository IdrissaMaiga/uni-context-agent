import type { NextRequest } from 'next/server';
import { ACCESS_COOKIE } from '../../../lib/auth/cookies.ts';
import { verifyAccessToken } from '../../../lib/auth/tokens.ts';
import { authConfig } from '../../../lib/config.ts';
import { db } from '../../../lib/db.ts';
import { handleChat } from '../../../lib/chat/handler.ts';
import { CSRF_FAILED, problem } from '../../../lib/http.ts';
import { chatRouteDependencies } from '../../../lib/chat/service.ts';
import { chatGate, readAccount } from '../../../lib/profile/account.ts';
import { clientIp, limitedChat, requestLimits } from '../../../lib/request-limits.ts';

// POST /api/chat: the answer as server-sent events (architecture.md, Sections 3.2 and 7.6). A
// student whose basic profile is incomplete is asked to complete it first (Section 8.5).
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const claims = await verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret);
  const refused = await chatGate(claims, userId => readAccount(db(), userId));
  if (refused) return refused;
  // A request that fails the CSRF check is refused before it can use up the account's question budget
  if (!chatRouteDependencies.csrfValid(request)) return problem(403, 'Forbidden', CSRF_FAILED);
  // Questions are limited per account, so that the paid generator cannot be run without bound (Section 9)
  const limit = requestLimits().chat.check(claims ? `user:${claims.sub}` : `ip:${clientIp(request.headers)}`);
  if (!limit.allowed) return limitedChat(limit);
  return handleChat(request, chatRouteDependencies);
}
