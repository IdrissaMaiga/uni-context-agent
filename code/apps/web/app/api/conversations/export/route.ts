import type { NextRequest } from 'next/server';
import { sessionTexts } from '../../../../lib/chat/session-texts.ts';
import { conversationRouteDependencies } from '../../../../lib/chat/service.ts';
import { db } from '../../../../lib/db.ts';
import { LOCALE_COOKIE, resolveLocale } from '../../../../lib/i18n/locale.ts';
import { handleExport, prismaExportStore } from './export.ts';

// GET /api/conversations/export?format=md|json[&id=...]: the student's own conversations as a file
// (architecture.md, Sections 3.2 and 4.4; the handler is export.ts)
export const dynamic = 'force-dynamic';

const store = prismaExportStore(db);

export function GET(request: NextRequest) {
  return handleExport(request, {
    claims: conversationRouteDependencies.claims,
    store,
    personalText: (sid, messageId) => sessionTexts().get(sid, messageId),
    locale: incoming => resolveLocale({ cookie: incoming.cookies.get(LOCALE_COOKIE)?.value, acceptLanguage: incoming.headers.get('accept-language') })
  });
}
