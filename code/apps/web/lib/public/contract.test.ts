import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  buildOpenApiDocument,
  ContextResponseSchema,
  DocumentDetailSchema,
  DocumentsResponseSchema,
  mcpToolDefinitions,
  ProblemSchema,
  renderContextMarkdown,
  renderDocumentMarkdown,
  renderDocumentsMarkdown,
  renderSourceMarkdown,
  renderSourcesMarkdown,
  renderTagsMarkdown,
  SourceDetailSchema,
  SourcesResponseSchema,
  TagsResponseSchema
} from '@rag/shared';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { PublicApi } from './api.ts';
import { BASE, DOC_TVSZ, fakeCatalogue, get, testApi } from './__fixtures__/fakes.ts';

// The contract test of Section 6.6: every resource answers in JSON that its schema accepts and in
// Markdown that is the rendering of that same JSON; the OpenAPI document is the one generated from
// the schemas; the MCP tools, reached through the SDK's own client, declare the generated schemas
// and return structured content the output schemas accept.

const tags = [{ slug: 'exams', label_hu: 'Vizsgák', label_en: 'Exams', group: 'topic', description: null, documents: 1 }];

const resources: Array<{ name: string; path: string; call: (api: PublicApi, request: Request) => Promise<Response>; schema: z.ZodType; markdown: (value: never) => string }> = [
  { name: 'context', path: '/api/v1/context?q=Meddig%20lehet%20vizsg%C3%A1ra%20jelentkezni%3F', call: (api, request) => api.context(request), schema: ContextResponseSchema, markdown: renderContextMarkdown },
  { name: 'sources', path: '/api/v1/sources?type=pdf,web_page&category=regulation,calendar&limit=1', call: (api, request) => api.sources(request), schema: SourcesResponseSchema, markdown: renderSourcesMarkdown },
  { name: 'source', path: `/api/v1/sources/${DOC_TVSZ}`, call: (api, request) => api.source(request, DOC_TVSZ), schema: SourceDetailSchema, markdown: renderSourceMarkdown },
  { name: 'documents', path: '/api/v1/documents?type=regulation,calendar&limit=1', call: (api, request) => api.documents(request), schema: DocumentsResponseSchema, markdown: renderDocumentsMarkdown },
  { name: 'document', path: `/api/v1/documents/${DOC_TVSZ}`, call: (api, request) => api.document(request, DOC_TVSZ), schema: DocumentDetailSchema, markdown: renderDocumentMarkdown },
  { name: 'tags', path: '/api/v1/tags', call: (api, request) => api.tags(request), schema: TagsResponseSchema, markdown: renderTagsMarkdown }
];

describe('contract of the resources', () => {
  for (const resource of resources) {
    it(`${resource.name}: JSON against the schema, Markdown as its rendering`, async () => {
      const { api } = testApi({ catalogue: fakeCatalogue(tags) });
      const json = await resource.call(api, get(resource.path));
      expect(json.status).toBe(200);
      expect(json.headers.get('content-type')).toBe('application/json; charset=utf-8');
      const value = resource.schema.parse(await json.json());

      const byParameter = await resource.call(api, get(`${resource.path}${resource.path.includes('?') ? '&' : '?'}format=markdown`));
      const byAccept = await resource.call(api, get(resource.path, { accept: 'text/markdown' }));
      for (const markdown of [byParameter, byAccept]) {
        expect(markdown.status).toBe(200);
        expect(markdown.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
        expect(await markdown.text()).toBe(resource.markdown(value as never));
      }
    });
  }

  it('the tag library is an empty list of the right shape while no tag exists', async () => {
    const { api } = testApi();
    const response = await api.tags(get('/api/v1/tags'));
    expect(TagsResponseSchema.parse(await response.json())).toEqual({ tags: [] });
  });

  it('errors are problem details of the schema', async () => {
    const { api } = testApi();
    const response = await api.context(get('/api/v1/context'));
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    ProblemSchema.parse(await response.json());
  });
});

describe('OpenAPI document', () => {
  it('is the document generated from the schemas', async () => {
    const { api } = testApi();
    const response = await api.openapi(get('/openapi.json'));
    expect(response.status).toBe(200);
    const served = (await response.json()) as Record<string, unknown>;
    expect(served).toEqual(buildOpenApiDocument(BASE));
    expect(served.openapi).toMatch(/^3\.1\./u);
    expect(served.jsonSchemaDialect).toBe('https://json-schema.org/draft/2020-12/schema');
  });

  it('describes every query parameter of the request schemas', () => {
    const document = buildOpenApiDocument(BASE) as { paths: Record<string, { get: { parameters: Array<{ name: string; style?: string; explode?: boolean }> } }> };
    const context = document.paths['/api/v1/context']!.get.parameters;
    expect(context.map(parameter => parameter.name)).toEqual(['q', 'lang', 'programme', 'type', 'tags', 'date', 'budget', 'format']);
    expect(context.find(parameter => parameter.name === 'tags')).toMatchObject({ style: 'form', explode: false });
    const sources = document.paths['/api/v1/sources']!.get.parameters;
    expect(sources.map(parameter => parameter.name)).toEqual(['type', 'category', 'lang', 'programme', 'tags', 'cursor', 'limit', 'format']);
    expect(sources.find(parameter => parameter.name === 'category')).toMatchObject({ style: 'form', explode: false });
  });

  it('marks the documents paths as deprecated and names their successor', () => {
    const document = buildOpenApiDocument(BASE) as { paths: Record<string, { get: { deprecated?: boolean; responses: Record<string, { headers?: Record<string, unknown> }> } }> };
    for (const path of ['/api/v1/documents', '/api/v1/documents/{id}']) {
      expect(document.paths[path]!.get.deprecated).toBe(true);
      expect(Object.keys(document.paths[path]!.get.responses['200']!.headers!)).toEqual(expect.arrayContaining(['Deprecation', 'Sunset', 'Link']));
    }
    expect(document.paths['/api/v1/sources']!.get.deprecated).toBeUndefined();
  });
});

async function mcpClient(api: PublicApi) {
  const fetchFn = async (url: string | URL, init?: RequestInit) => {
    const request = new Request(url, init);
    request.headers.set('x-forwarded-for', '203.0.113.7');
    return request.method === 'POST' ? api.mcp(request) : api.mcpNotAllowed(request);
  };
  const client = new Client({ name: 'contract-test', version: '1.0.0' });
  // The SDK declares its optional fields without undefined, which exactOptionalPropertyTypes refuses
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/api/mcp`), { fetch: fetchFn }) as unknown as Transport;
  await client.connect(transport);
  return client;
}

describe('MCP tools through the SDK client', () => {
  it('declare the generated input and output schemas and the read-only annotations', async () => {
    const { api } = testApi();
    const client = await mcpClient(api);
    const { tools } = await client.listTools();
    const generated = mcpToolDefinitions();
    expect(tools.map(tool => tool.name)).toEqual(['search_university_documents', 'list_university_sources', 'list_university_documents']);
    expect(tools.find(tool => tool.name === 'list_university_documents')!.description).toMatch(/^Deprecated: use list_university_sources/u);
    for (const tool of tools) {
      const expected = generated.find(item => item.name === tool.name)!;
      expect(tool.inputSchema).toEqual(expected.inputSchema);
      expect(tool.outputSchema).toEqual(expected.outputSchema);
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true, openWorldHint: false, destructiveHint: false });
    }
    await client.close();
  });

  it('search_university_documents returns the context as structured content', async () => {
    const { api } = testApi();
    const client = await mcpClient(api);
    const result = await client.callTool({ name: 'search_university_documents', arguments: { q: 'Meddig lehet vizsgára jelentkezni?', budget: 2000 } });
    expect(result.isError).toBeFalsy();
    const context = ContextResponseSchema.parse(result.structuredContent);
    expect(context.budget.limit).toBe(2000);
    expect(context.context.map(block => block.n)).toEqual([1, 2]);
    expect(JSON.parse((result.content as Array<{ type: string; text: string }>)[0]!.text)).toEqual(result.structuredContent);
    await client.close();
  });

  it('list_university_documents returns the catalogue as structured content', async () => {
    const { api } = testApi();
    const client = await mcpClient(api);
    const result = await client.callTool({ name: 'list_university_documents', arguments: { type: ['regulation'] } });
    const page = DocumentsResponseSchema.parse(result.structuredContent);
    expect(page.documents.map(document => document.id)).toEqual([DOC_TVSZ]);
    await client.close();
  });

  it('list_university_sources returns the catalogue of sources as structured content', async () => {
    const { api } = testApi();
    const client = await mcpClient(api);
    const result = await client.callTool({ name: 'list_university_sources', arguments: { type: ['pdf'] } });
    const page = SourcesResponseSchema.parse(result.structuredContent);
    expect(page.sources.map(source => [source.source_id, source.type])).toEqual([[DOC_TVSZ, 'pdf']]);
    await client.close();
  });

  it('an invalid argument is a tool error, not a protocol error', async () => {
    const { api } = testApi();
    const client = await mcpClient(api);
    const result = await client.callTool({ name: 'search_university_documents', arguments: { q: '' } });
    expect(result.isError).toBe(true);
    expect((result.content as Array<{ text: string }>)[0]!.text).toMatch(/^invalid-request: q:/u);
    await client.close();
  });
});
