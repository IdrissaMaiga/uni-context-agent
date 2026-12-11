import { preflight } from '../../lib/public/http.ts';
import { publicApi } from '../../lib/public/server.ts';

// GET /openapi.json: the OpenAPI 3.1 document generated from the contract (Section 6.6)
export const dynamic = 'force-dynamic';

export const GET = (request: Request) => publicApi().openapi(request);
export const OPTIONS = () => preflight();
