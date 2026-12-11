import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { mcpToolDefinitions, PUBLIC_API_VERSION, type McpToolName } from '@rag/shared';
import { BODY_LIMITS, BodyTooLargeError, readLimitedText } from '../request-limits.ts';
import type { Outcome, PublicCore } from './core.ts';

// The MCP server of the public API (architecture.md, Section 6.6): Streamable HTTP in stateless
// mode, one server and transport per request, answers as JSON rather than a stream. It offers three
// read-only tools (the search, the sources catalogue and its deprecated first form) whose input and output schemas are the JSON Schemas generated from the contract
// (mcpToolDefinitions of @rag/shared), which is why the low-level server is used: the tool list
// is served exactly as generated. A call is validated against the same Zod schema and answered by
// the same core functions as the HTTP resources, with structured content and its JSON text.

export const MCP_SERVER_NAME = 'uni-context-agent';

export const MCP_INSTRUCTIONS =
  'Official sources of Óbuda University (Budapest): study and examination regulations, curricula, subject sheets, timetables, the academic calendar and procedures, as web pages, PDF, Word and spreadsheet files, in Hungarian and English. ' +
  'Call search_university_documents with the user question to get cited passages and an evidence decision; answer only from the passages and cite them. ' +
  'Call list_university_sources to see which sources are covered (list_university_documents is its deprecated first form).';

function toResult(outcome: Outcome<object>): CallToolResult {
  if (!outcome.ok) return { isError: true, content: [{ type: 'text', text: `${outcome.type}: ${outcome.detail}` }] };
  return { content: [{ type: 'text', text: JSON.stringify(outcome.value) }], structuredContent: outcome.value as Record<string, unknown> };
}

export function createMcpServer(core: PublicCore): Server {
  const server = new Server({ name: MCP_SERVER_NAME, title: 'Uni Context Agent', version: PUBLIC_API_VERSION }, { capabilities: { tools: { listChanged: false } }, instructions: MCP_INSTRUCTIONS });
  const tools = mcpToolDefinitions();
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async request => {
    const name = request.params.name as McpToolName;
    const args = request.params.arguments ?? {};
    switch (name) {
      case 'search_university_documents':
        return toResult(await core.context(args));
      case 'list_university_sources':
        return toResult(await core.sources(args));
      // Deprecated: the first shape of the catalogue, kept for clients that named it
      case 'list_university_documents':
        return toResult(await core.documents(args));
      default:
        throw new McpError(ErrorCode.InvalidParams, `Unknown tool ${String(request.params.name)}`);
    }
  });
  return server;
}

// A JSON-RPC error answer of the transport's form, for what is refused before the transport runs
function jsonRpcError(status: number, code: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }), { status, headers: { 'Content-Type': 'application/json' } });
}

export const BATCH_REFUSED_MESSAGE = 'Invalid Request: JSON-RPC batches are not accepted; send one message per request.';

// One POST of the Streamable HTTP transport; without a session id generator the transport is
// stateless. The body is read here under its cap, and a JSON-RPC batch is refused (audit round 2,
// D4): every POST then carries one message, so the per-address limit counts every tool call, and
// one request can no longer spend the daily model-call cap with a hundred calls. The protocol
// revision of 2025-06-18 removed batching, so no current client needs it.
export async function handleMcpPost(request: Request, core: PublicCore): Promise<Response> {
  let parsed: unknown;
  try {
    const text = await readLimitedText(request, BODY_LIMITS.mcp);
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof BodyTooLargeError) return jsonRpcError(413, -32000, `Payload Too Large: the body may hold at most ${error.limit} bytes`);
    return jsonRpcError(400, -32700, 'Parse error: Invalid JSON');
  }
  if (Array.isArray(parsed)) return jsonRpcError(400, -32600, BATCH_REFUSED_MESSAGE);

  const server = createMcpServer(core);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true, maxRequestBodySize: BODY_LIMITS.mcp });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request, { parsedBody: parsed });
  } finally {
    await server.close();
  }
}
