import { preflight } from '../../../../lib/public/http.ts';
import { publicApi } from '../../../../lib/public/server.ts';

// Any other path under /api/v1/: a not-found problem detail rather than the default page of
// Next.js, so that every error of the public API is an RFC 9457 problem (Section 6.6)
export const dynamic = 'force-dynamic';

const notFound = (request: Request) => publicApi().notFound(request);
export const GET = notFound;
export const HEAD = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = () => preflight();
