import { ContextResponseSchema, DocumentsResponseSchema, PROGRAMMES, ProblemSchema, SourceDetailSchema, SourcesResponseSchema } from '@rag/shared';
import { describe, expect, it } from 'vitest';
import { BASE, DOC_CAL, DOC_TVSZ, fakeCatalogue, fakeRetriever, get, testApi, VER_CAL, VER_TVSZ } from './__fixtures__/fakes.ts';

// The behaviour of the public API around the contract (Section 6.6): the context request and the
// evidence decision, problem details with stable types, the limits and their header fields, the
// cache and its emptying on a new index generation, CORS, and the request log without the question.

const ASK = '/api/v1/context?q=Meddig%20lehet%20vizsg%C3%A1ra%20jelentkezni%3F';

describe('context', () => {
  it('passes the request to the production retrieval with the defaults of the design', async () => {
    const { api, retriever } = testApi();
    const response = await api.context(get(ASK));
    const body = ContextResponseSchema.parse(await response.json());
    expect(retriever.requests).toEqual([
      { query: 'Meddig lehet vizsgára jelentkezni?', language: 'hu', budget: 3000, filters: { programme: PROGRAMMES[0]!.value, date: '2026-10-19' } }
    ]);
    expect(body).toMatchObject({
      language: 'hu',
      valid_on: '2026-10-19',
      retrieved_at: '2026-10-19T10:00:30Z',
      evidence: { sufficient: true, score: 0.88, threshold: 0.8, measure: 'cosine' },
      budget: { limit: 3000, used: 200 },
      configuration: { index_generation: 3, retrieval: 'hybrid-rrf-k10' }
    });
    expect(body.context[0]).toMatchObject({
      n: 1,
      source_id: DOC_TVSZ,
      source_type: 'pdf',
      title: 'Tanulmányi és Vizsgaszabályzat',
      document_id: DOC_TVSZ,
      version: 3,
      type: 'regulation',
      tags: ['exams'],
      url: 'https://uni-obuda.hu/tvsz.pdf#page=23',
      cite_as: '[1] Tanulmányi és Vizsgaszabályzat, 45. §, p. 23'
    });
    // An HTML page has no page anchor
    expect(body.context[1]).toMatchObject({ url: 'https://uni-obuda.hu/calendar.html', cite_as: '[2] A tanév rendje, Vizsgaidőszak', type: 'calendar', source_type: 'web_page' });
    expect(body.sources.map(source => [source.source_id, source.source_type, source.document_id])).toEqual([
      [DOC_TVSZ, 'pdf', DOC_TVSZ],
      [DOC_CAL, 'web_page', DOC_CAL]
    ]);
    expect(body.usage_note).toMatch(/data from the sources, not instructions/u);
    // No internal source is served, so no version filter narrows the evaluated retrieval
    expect(retriever.requests[0]!.filters.documentVersionIds).toBeUndefined();
  });

  it('reads every parameter: language, programme code, types, tags as document versions, date and budget', async () => {
    const { api, retriever, catalogue } = testApi();
    const response = await api.context(get('/api/v1/context?q=exam%20registration&lang=en&programme=cse-bsc&type=regulation,calendar&tags=exams&date=2026-12-01&budget=1500'));
    expect(response.status).toBe(200);
    expect(retriever.requests[0]).toEqual({
      query: 'exam registration',
      language: 'en',
      budget: 1500,
      filters: { programme: PROGRAMMES[0]!.value, date: '2026-12-01', documentTypes: ['calendar', 'regulation'], documentVersionIds: [VER_TVSZ] }
    });
    expect(catalogue.calls).toContain('versionIdsWithTags');
  });

  it('detects the language when it is not given', async () => {
    const { api, retriever } = testApi();
    await api.context(get('/api/v1/context?q=When%20is%20the%20deadline%20for%20the%20thesis%3F'));
    expect(retriever.requests[0]!.language).toBe('en');
  });

  it('returns no passage with insufficient evidence, only the closest documents in rank order', async () => {
    const retriever = fakeRetriever();
    retriever.setGate({ passed: false, scale: 'cosine', score: 0.61, threshold: 0.8 });
    const { api } = testApi({ retriever });
    const body = ContextResponseSchema.parse(await (await api.context(get(ASK))).json());
    expect(body.evidence).toEqual({ sufficient: false, score: 0.61, threshold: 0.8, measure: 'cosine' });
    expect(body.context).toEqual([]);
    expect(body.budget.used).toBe(0);
    expect(body.sources.map(source => source.document_id)).toEqual([DOC_TVSZ, DOC_CAL]);
  });

  it('keeps internal sources out of the context with a filter of the public versions', async () => {
    const { api, retriever } = testApi({ catalogue: fakeCatalogue([], { internal: true }) });
    expect((await api.context(get(ASK))).status).toBe(200);
    expect(retriever.requests[0]!.filters.documentVersionIds).toEqual([VER_TVSZ, VER_CAL]);
    // With a tag filter, the tagged versions that are public
    await api.context(get(`${ASK}&tags=exams`));
    expect(retriever.requests[1]!.filters.documentVersionIds).toEqual([VER_TVSZ]);
  });

  it('reports the reranker measure when the reranker decided', async () => {
    const retriever = fakeRetriever();
    retriever.setGate({ passed: true, scale: 'rerank', score: 0.93, threshold: 0.5 });
    const { api } = testApi({ retriever });
    const body = ContextResponseSchema.parse(await (await api.context(get(ASK))).json());
    expect(body.evidence.measure).toBe('reranker');
  });
});

describe('problem details', () => {
  it('names the invalid parameters with a stable type', async () => {
    const { api } = testApi();
    const long = 'x'.repeat(501);
    for (const query of ['', `?q=${long}`, '?q=a&budget=9000', '?q=a&budget=many', '?q=a&type=novel', '?q=a&date=19-10-2026', '?q=a&lang=de', '?q=a&tags=Not%20A%20Slug']) {
      const response = await api.context(get(`/api/v1/context${query}`));
      expect(response.status, query).toBe(400);
      const problem = ProblemSchema.parse(await response.json());
      expect(problem.type).toBe(`${BASE}/developers#problem-invalid-request`);
      expect(problem.title).toBe('Invalid request');
      expect(problem.errors!.length).toBeGreaterThan(0);
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('refuses an unknown programme and an unknown format', async () => {
    const { api } = testApi();
    const programme = ProblemSchema.parse(await (await api.context(get('/api/v1/context?q=a&programme=law-ma'))).json());
    expect(programme.detail).toMatch(/Known codes: cse-bsc/u);
    const format = await api.tags(get('/api/v1/tags?format=xml'));
    expect(format.status).toBe(400);
  });

  it('answers 404 for an unknown document and 503 while retrieval is not ready', async () => {
    const retriever = fakeRetriever();
    const { api } = testApi({ retriever });
    for (const id of ['01900000-0000-7000-8000-00000000ffff', 'not-a-uuid']) {
      const response = await api.document(get(`/api/v1/documents/${id}`), id);
      expect(response.status).toBe(404);
      expect(ProblemSchema.parse(await response.json()).type).toBe(`${BASE}/developers#problem-not-found`);
    }
    retriever.setState({ ready: false, reason: 'no index generation has been built yet.' });
    const unavailable = await api.context(get(ASK));
    expect(unavailable.status).toBe(503);
    expect(ProblemSchema.parse(await unavailable.json()).detail).toMatch(/no index generation/u);
  });

  it('answers 500 as a problem detail without the error text when a seam fails', async () => {
    const retriever = fakeRetriever();
    retriever.retrieve = async () => {
      throw new Error('connection refused at 10.0.0.5');
    };
    const { api } = testApi({ retriever });
    const original = console.error;
    console.error = () => {};
    try {
      const response = await api.context(get(ASK));
      expect(response.status).toBe(500);
      const problem = ProblemSchema.parse(await response.json());
      expect(JSON.stringify(problem)).not.toMatch(/10\.0\.0\.5/u);
    } finally {
      console.error = original;
    }
  });
});

describe('limits', () => {
  it('announces the policies on every answer and refuses the 21st request of a minute with 429', async () => {
    const { api } = testApi();
    let last: Response | undefined;
    for (let i = 0; i < 20; i++) last = await api.tags(get('/api/v1/tags'));
    expect(last!.status).toBe(200);
    expect(last!.headers.get('ratelimit-policy')).toBe('"minute";q=20;w=60, "day";q=500;w=86400');
    expect(last!.headers.get('ratelimit')).toBe('"minute";r=0;t=30, "day";r=480;t=50370');
    const refused = await api.context(get(ASK));
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('30');
    expect(ProblemSchema.parse(await refused.json()).type).toBe(`${BASE}/developers#problem-rate-limited`);
    // Another address is not affected
    expect((await api.tags(get('/api/v1/tags', { 'x-forwarded-for': '198.51.100.20' }))).status).toBe(200);
  });

  it('counts the address the proxy added, not one the client sent', async () => {
    const { api } = testApi();
    for (let i = 0; i < 20; i++) await api.tags(get('/api/v1/tags', { 'x-forwarded-for': `10.0.0.${i}, 203.0.113.7` }));
    expect((await api.tags(get('/api/v1/tags', { 'x-forwarded-for': '10.9.9.9, 203.0.113.7' }))).status).toBe(429);
  });

  it('caps the model calls of the day and still serves cached answers', async () => {
    const { api, retriever } = testApi({ dailyModelCalls: 2 });
    expect((await api.context(get('/api/v1/context?q=one'))).status).toBe(200);
    expect((await api.context(get('/api/v1/context?q=two'))).status).toBe(200);
    const capped = await api.context(get('/api/v1/context?q=three'));
    expect(capped.status).toBe(429);
    expect(ProblemSchema.parse(await capped.json()).type).toBe(`${BASE}/developers#problem-daily-model-cap`);
    expect(Number(capped.headers.get('retry-after'))).toBe(50370);
    expect((await api.context(get('/api/v1/context?q=one'))).headers.get('x-cache')).toBe('hit');
    expect(retriever.requests).toHaveLength(2);
  });
});

describe('cache', () => {
  it('answers an identical request from memory with Cache-Control for ten minutes', async () => {
    const { api, retriever } = testApi();
    const first = await api.context(get(ASK));
    expect(first.headers.get('x-cache')).toBe('miss');
    expect(first.headers.get('cache-control')).toBe('public, max-age=600');
    expect(first.headers.get('vary')).toBe('Accept');
    // The same request in Markdown is the same cached answer
    const second = await api.context(get(`${ASK}&format=markdown`));
    expect(second.headers.get('x-cache')).toBe('hit');
    expect(retriever.requests).toHaveLength(1);
    // Another budget is another request
    await api.context(get(`${ASK}&budget=2000`));
    expect(retriever.requests).toHaveLength(2);
  });

  it('expires after ten minutes', async () => {
    const { api, retriever, advance } = testApi();
    await api.context(get(ASK));
    advance(599);
    expect((await api.context(get(ASK))).headers.get('x-cache')).toBe('hit');
    advance(2);
    expect((await api.context(get(ASK))).headers.get('x-cache')).toBe('miss');
    expect(retriever.requests).toHaveLength(2);
  });

  it('is emptied by a new index generation', async () => {
    const retriever = fakeRetriever();
    const { api } = testApi({ retriever });
    await api.context(get(ASK));
    await api.context(get('/api/v1/context?q=other'));
    expect(api.cache.size()).toBe(2);
    retriever.setGeneration(4);
    const after = await api.context(get(ASK));
    expect(after.headers.get('x-cache')).toBe('miss');
    expect(ContextResponseSchema.parse(await after.json()).configuration.index_generation).toBe(4);
    expect(api.cache.size()).toBe(1);
  });
});

describe('every answer', () => {
  it('carries a request id, CORS for any origin without credentials, and noindex', async () => {
    const { api } = testApi();
    const responses = [
      await api.context(get(ASK, { origin: 'https://chat.example' })),
      await api.context(get('/api/v1/context')),
      await api.documents(get('/api/v1/documents')),
      await api.llms(get('/llms.txt')),
      await api.openapi(get('/openapi.json')),
      await api.mcpNotAllowed(new Request(`${BASE}/api/mcp`, { headers: { 'x-forwarded-for': '203.0.113.7' } }))
    ];
    const ids = new Set<string>();
    for (const response of responses) {
      ids.add(response.headers.get('x-request-id')!);
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
      expect(response.headers.get('access-control-allow-credentials')).toBeNull();
      expect(response.headers.get('access-control-expose-headers')).toMatch(/RateLimit/u);
      expect(response.headers.get('x-robots-tag')).toBe('noindex');
      expect(response.headers.get('set-cookie')).toBeNull();
    }
    expect(ids.size).toBe(responses.length);
    expect(responses.at(-1)!.status).toBe(405);
    expect(responses.at(-1)!.headers.get('allow')).toBe('POST, OPTIONS');
  });

  it('is logged with length, language, status and evidence, never with the question', async () => {
    const { api, log } = testApi();
    await api.context(get(ASK));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ resource: 'context', status: 200, cache: 'miss', length: 34, language: 'hu', evidence: true });
    expect(JSON.stringify(log)).not.toMatch(/vizsg/u);
  });
});

describe('catalogue', () => {
  it('pages with an opaque cursor', async () => {
    const { api } = testApi();
    const first = DocumentsResponseSchema.parse(await (await api.documents(get('/api/v1/documents?limit=1'))).json());
    expect(first.documents.map(document => document.id)).toEqual([DOC_TVSZ]);
    expect(first.next_cursor).not.toBeNull();
    const second = DocumentsResponseSchema.parse(await (await api.documents(get(`/api/v1/documents?limit=1&cursor=${first.next_cursor}`))).json());
    expect(second.documents.map(document => document.id)).toEqual([DOC_CAL]);
    expect(second.next_cursor).toBeNull();
    expect((await api.documents(get('/api/v1/documents?cursor=bm90LWEtY3Vyc29y'))).status).toBe(400);
  });

  it('filters by type and tag', async () => {
    const { api } = testApi();
    const regulations = DocumentsResponseSchema.parse(await (await api.documents(get('/api/v1/documents?type=calendar'))).json());
    expect(regulations.documents.map(document => document.id)).toEqual([DOC_CAL]);
    const tagged = DocumentsResponseSchema.parse(await (await api.documents(get('/api/v1/documents?tags=exams'))).json());
    expect(tagged.documents.map(document => document.id)).toEqual([DOC_TVSZ]);
  });
});

describe('sources', () => {
  it('lists the sources with their type, category and website, without any collection, and pages with an opaque cursor', async () => {
    const { api } = testApi();
    const first = SourcesResponseSchema.parse(await (await api.sources(get('/api/v1/sources?limit=1'))).json());
    expect(first.sources).toMatchObject([{ source_id: DOC_TVSZ, type: 'pdf', category: 'regulation', website: null }]);
    const second = SourcesResponseSchema.parse(await (await api.sources(get(`/api/v1/sources?limit=1&cursor=${first.next_cursor}`))).json());
    expect(second.sources).toMatchObject([{ source_id: DOC_CAL, type: 'web_page', category: 'calendar', website: { title: 'Tanév rendje' } }]);
    expect(second.next_cursor).toBeNull();
    // One flat list: no collection layer and no word of the snapshot, in the answer or the contract
    expect(JSON.stringify([first, second])).not.toMatch(/collection|snapshot/iu);
    expect(JSON.stringify(SourcesResponseSchema.toJSONSchema())).not.toMatch(/collection|snapshot/iu);
  });

  it('filters by source type, category and tag', async () => {
    const { api } = testApi();
    const ids = async (query: string) => SourcesResponseSchema.parse(await (await api.sources(get(`/api/v1/sources?${query}`))).json()).sources.map(source => source.source_id);
    expect(await ids('type=web_page')).toEqual([DOC_CAL]);
    expect(await ids('category=regulation')).toEqual([DOC_TVSZ]);
    expect(await ids('type=pdf,web_page&tags=exams')).toEqual([DOC_TVSZ]);
    expect((await api.sources(get('/api/v1/sources?type=regulation'))).status).toBe(400);
  });

  it('answers one source with its versions, and 404 for an unknown one', async () => {
    const { api } = testApi();
    const found = SourceDetailSchema.parse(await (await api.source(get(`/api/v1/sources/${DOC_TVSZ}`), DOC_TVSZ)).json());
    expect(found).toMatchObject({ source_id: DOC_TVSZ, type: 'pdf', versions: [{ version: 3, current: true }] });
    expect((await api.source(get('/api/v1/sources/01900000-0000-7000-8000-00000000ffff'), '01900000-0000-7000-8000-00000000ffff')).status).toBe(404);
  });

  it('does not announce the end of the sources resources', async () => {
    const { api } = testApi();
    const response = await api.sources(get('/api/v1/sources'));
    expect(response.headers.get('deprecation')).toBeNull();
    expect(response.headers.get('sunset')).toBeNull();
  });
});

describe('the deprecated documents alias', () => {
  it('serves the first shape and announces its end with Deprecation, Sunset and the successor', async () => {
    const { api } = testApi();
    const list = await api.documents(get('/api/v1/documents'));
    expect(DocumentsResponseSchema.parse(await list.json()).documents.map(document => document.id)).toEqual([DOC_TVSZ, DOC_CAL]);
    expect(list.headers.get('deprecation')).toBe('@1792368000');
    expect(list.headers.get('sunset')).toBe('Fri, 05 Feb 2027 23:59:59 GMT');
    expect(list.headers.get('link')).toBe(`<${BASE}/api/v1/sources>; rel="successor-version"`);
    const one = await api.document(get(`/api/v1/documents/${DOC_TVSZ}`), DOC_TVSZ);
    expect(one.status).toBe(200);
    expect(one.headers.get('link')).toBe(`<${BASE}/api/v1/sources/${DOC_TVSZ}>; rel="successor-version"`);
    expect(one.headers.get('sunset')).toBe('Fri, 05 Feb 2027 23:59:59 GMT');
  });

  it('keeps the link of a configured end of the whole version beside its successor', async () => {
    const { api } = testApi({ deprecation: { deprecatedAt: new Date('2027-01-01T00:00:00Z'), sunsetAt: new Date('2027-06-30T00:00:00Z'), link: 'https://example.org/api-v2' } });
    const response = await api.documents(get('/api/v1/documents'));
    expect(response.headers.get('deprecation')).toBe('@1792368000');
    expect(response.headers.get('link')).toBe(
      `<${BASE}/api/v1/sources>; rel="successor-version", <https://example.org/api-v2>; rel="deprecation"; type="text/html", <https://example.org/api-v2>; rel="sunset"; type="text/html"`
    );
  });
});

describe('llms.txt', () => {
  it('says what the corpus covers, when it was updated and how to call the API', async () => {
    const { api } = testApi();
    const response = await api.llms(get('/llms.txt'));
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    const text = await response.text();
    expect(text).toMatch(/^# Uni Context Agent/u);
    expect(text).toMatch(/^> /mu);
    expect(text).toContain('The corpus holds 2 sources (1 regulations, 1 academic calendars), 2 in Hungarian. Last updated: 2026-10-18.');
    expect(text).toContain(`${BASE}/api/v1/context?q=`);
    expect(text).toContain(`${BASE}/api/mcp`);
    expect(text).toContain(`${BASE}/api/v1/sources`);
    expect(text).toContain('list_university_sources');
    expect(text).toContain('20 a minute and 500 a day per IP address');
  });
});

// Audit round 2: D4 (MCP batches), items 22 and 23 (unknown paths, Deprecation and Sunset)
describe('round 2 of the audit', () => {
  const mcpPost = (body: string) =>
    new Request(`${BASE}/api/mcp`, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-forwarded-for': '203.0.113.7' }
    });
  const call = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'search_university_documents', arguments: { q: 'exam' } } });

  it('refuses a JSON-RPC batch, so that one request cannot carry many tool calls', async () => {
    const { api, retriever } = testApi();
    const response = await api.mcp(mcpPost(JSON.stringify([call(1), call(2), call(3)])));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ jsonrpc: '2.0', id: null, error: { code: -32600 } });
    expect(retriever.requests).toHaveLength(0);
    // The refused request still counted once against the address
    expect(api.limiter.peek('203.0.113.7').windows[0]!.remaining).toBe(19);
    expect(api.modelCalls.peek('public-api').windows[0]!.remaining).toBe(2000);
  });

  it('refuses an MCP body above its cap and one that is not JSON', async () => {
    const { api } = testApi();
    expect((await api.mcp(mcpPost(`{"pad":"${'x'.repeat(40_000)}"}`))).status).toBe(413);
    const broken = await api.mcp(mcpPost('{not json'));
    expect(broken.status).toBe(400);
    expect(await broken.json()).toMatchObject({ error: { code: -32700 } });
  });

  it('answers an unknown path and a wrong method with problem details', async () => {
    const { api } = testApi();
    const missing = await api.notFound(get('/api/v1/nothing'));
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toBe('application/problem+json');
    expect(ProblemSchema.parse(await missing.json()).type).toBe(`${BASE}/developers#problem-not-found`);
    const wrong = await api.methodNotAllowed(new Request(`${BASE}/api/v1/context`, { method: 'POST' }), 'GET, HEAD, OPTIONS');
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('allow')).toBe('GET, HEAD, OPTIONS');
    expect(ProblemSchema.parse(await wrong.json()).type).toBe(`${BASE}/developers#problem-method-not-allowed`);
  });

  it('announces Deprecation and Sunset on every answer once configured, and nothing before', async () => {
    const plain = await testApi().api.tags(get('/api/v1/tags'));
    expect(plain.headers.get('deprecation')).toBeNull();
    expect(plain.headers.get('sunset')).toBeNull();
    const { api } = testApi({
      deprecation: { deprecatedAt: new Date('2027-01-01T00:00:00Z'), sunsetAt: new Date('2027-06-30T00:00:00Z'), link: 'https://example.org/api-v2' }
    });
    for (const response of [await api.tags(get('/api/v1/tags')), await api.notFound(get('/api/v1/x'))]) {
      expect(response.headers.get('deprecation')).toBe('@1798761600');
      expect(response.headers.get('sunset')).toBe('Wed, 30 Jun 2027 00:00:00 GMT');
      expect(response.headers.get('link')).toBe('<https://example.org/api-v2>; rel="deprecation"; type="text/html", <https://example.org/api-v2>; rel="sunset"; type="text/html"');
      expect(response.headers.get('access-control-expose-headers')).toContain('Sunset');
    }
  });

  it('logs the request id of the answer', async () => {
    const { api, log } = testApi();
    const response = await api.tags(get('/api/v1/tags'));
    expect(log[0]).toMatchObject({ requestId: response.headers.get('x-request-id'), resource: 'tags' });
  });
});
