import { preflight } from '../../../lib/public/http.ts';
import { publicApi } from '../../../lib/public/server.ts';

// /api/mcp: the MCP server of the public API over Streamable HTTP, stateless (Section 6.6)
export const dynamic = 'force-dynamic';

export const POST = (request: Request) => publicApi().mcp(request);
export const GET = (request: Request) => publicApi().mcpNotAllowed(request);
export const DELETE = (request: Request) => publicApi().mcpNotAllowed(request);
export const OPTIONS = () => preflight();
