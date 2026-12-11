import { preflight } from '../../lib/public/http.ts';
import { publicApi } from '../../lib/public/server.ts';

// GET /llms.txt: what the corpus covers and how to call the public API (Section 6.6)
export const dynamic = 'force-dynamic';

export const GET = (request: Request) => publicApi().llms(request);
export const OPTIONS = () => preflight();
