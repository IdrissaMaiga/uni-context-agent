import { NextResponse, type NextRequest } from 'next/server';
import { readProjectEnv } from '@rag/shared';
import { ACCESS_COOKIE } from '../../../lib/auth/cookies.ts';
import { verifyAccessToken } from '../../../lib/auth/tokens.ts';
import { loadedBm25Generation } from '../../../lib/chat/retrieval.ts';
import { sessionTexts } from '../../../lib/chat/session-texts.ts';
import { authConfig } from '../../../lib/config.ts';
import { db } from '../../../lib/db.ts';
import { cachedProbe, checkHealth, isLocalAddress, probeProvider, providerModelsUrl, publicHealth, type ProviderProbe } from '../../../lib/health.ts';
import { activeIndex, lastFinishedFetch, thresholdWarnings } from '../../../lib/health-probes.ts';
import { requestLogger } from '../../../lib/log.ts';
import { neptun } from '../../../lib/neptun.ts';
import { profileContextSize } from '../../../lib/profile/server.ts';
import { publicLoadedBm25Generation } from '../../../lib/public/retrieval.ts';
import { clientIp, limited, requestLimits } from '../../../lib/request-limits.ts';

// GET /api/health (architecture.md, Section 11): 200 when the database answers, 503 otherwise. The
// route stays public, so that a monitor needs no account, but an anonymous caller from outside
// gets the status alone and is limited per address; the full report (index generation of each
// retrieval service, session stores, provider, the fetcher's last finished run, warnings) is for
// administrators and for callers on the server itself (audit round 2, D16).
export const dynamic = 'force-dynamic';

// One provider probe a minute for the whole process, whoever asks
const holder = globalThis as typeof globalThis & { ragProviderProbe?: { url: string; run: () => Promise<ProviderProbe> } };
function providerProbe(url: string): () => Promise<ProviderProbe> {
  if (holder.ragProviderProbe?.url !== url) holder.ragProviderProbe = { url, run: cachedProbe(() => probeProvider(url)) };
  return holder.ragProviderProbe.run;
}

async function fullReportAllowed(request: NextRequest, ip: string): Promise<boolean> {
  if (isLocalAddress(ip)) return true;
  const claims = await verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value, authConfig().secret).catch(() => null);
  return claims?.role === 'administrator';
}

export async function GET(request: NextRequest) {
  const ip = clientIp(request.headers);
  const full = await fullReportAllowed(request, ip);
  if (!full) {
    const limit = requestLimits().health.check(`ip:${ip}`);
    if (!limit.allowed) return limited(limit, 'Too many requests', 'The health route is limited per address.');
  }

  const env = readProjectEnv();
  const report = await checkHealth({
    database: () => db().$queryRaw`select 1`,
    index: () => activeIndex(db()),
    loadedGenerations: () => ({ chat: loadedBm25Generation(), publicApi: publicLoadedBm25Generation() }),
    sessionStore: () => ({ neptunLinks: neptun().links.size(), personalTexts: sessionTexts().size(), profileFacts: profileContextSize() }),
    // The probe sends no key; it is skipped until the service has one, so that a server without
    // OpenRouter is not reported as cut off from a provider it does not use
    provider: env.OPENROUTER_API_KEY ? providerProbe(providerModelsUrl(env.OPENROUTER_BASE_URL)) : null,
    fetcher: () => lastFinishedFetch(db()),
    warnings: () => thresholdWarnings(db())
  });
  if (report.status !== 'ok') requestLogger(request, { route: 'health' }).warn('health_unavailable', { database: report.database.status });
  return NextResponse.json(full ? report : publicHealth(report), { status: report.status === 'ok' ? 200 : 503, headers: { 'cache-control': 'no-store' } });
}
