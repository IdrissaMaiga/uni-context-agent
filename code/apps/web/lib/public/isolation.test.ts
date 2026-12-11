import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

// The public API never reads the session store, never calls a Neptun tool and never generates
// (Section 6.6). Two checks: the module graph of its route files, followed through every run-time
// import, reaches none of the modules that hold the session store, the Neptun link, the profile
// context, the chat or the generator; and with those modules replaced by traps, every resource
// and both MCP tools answer while no trap is ever loaded.

// vi.mock is hoisted above the imports, so the trap is created in vi.hoisted
const { loaded, trap } = vi.hoisted(() => {
  const loaded: string[] = [];
  const trap = (name: string) => () => {
    loaded.push(name);
    return { default: () => loaded.push(`${name} called`) };
  };
  return { loaded, trap };
});
vi.mock('@rag/neptun', trap('@rag/neptun'));
vi.mock('@rag/profile', trap('@rag/profile'));
vi.mock('@rag/generation', trap('@rag/generation'));
vi.mock('../neptun.ts', trap('lib/neptun.ts'));
vi.mock('../chat/session-texts.ts', trap('lib/chat/session-texts.ts'));
vi.mock('../chat/service.ts', trap('lib/chat/service.ts'));
vi.mock('../profile/server.ts', trap('lib/profile/server.ts'));
vi.mock('../auth/session.ts', trap('lib/auth/session.ts'));

const web = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const ROUTES = ['app/api/v1/context/route.ts', 'app/api/v1/sources/route.ts', 'app/api/v1/sources/[id]/route.ts', 'app/api/v1/documents/route.ts', 'app/api/v1/documents/[id]/route.ts', 'app/api/v1/tags/route.ts', 'app/api/mcp/route.ts', 'app/llms.txt/route.ts', 'app/openapi.json/route.ts'];

// Packages and application modules the API must not load
const FORBIDDEN_PACKAGES = ['@rag/neptun', '@rag/profile', '@rag/generation'];
const FORBIDDEN_LOCAL = [/^lib\/neptun\.ts$/u, /^lib\/profile\//u, /^lib\/auth\//u, /^lib\/chat\/(?!date\.ts$)/u];

// Run-time imports of a source file: type-only imports are erased and do not count
function runtimeImports(source: string): string[] {
  const specifiers: string[] = [];
  const statement = /^\s*(import|export)\s+(type\s+)?[^'";]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'|import\(\s*'([^']+)'\s*\)/gmu;
  for (const match of source.matchAll(statement)) {
    if (match[2]) continue;
    specifiers.push((match[3] ?? match[4] ?? match[5])!);
  }
  return specifiers;
}

function graph(): { files: Set<string>; packages: Map<string, string> } {
  const files = new Set<string>();
  const packages = new Map<string, string>();
  const queue = ROUTES.map(route => join(web, route));
  while (queue.length > 0) {
    const file = queue.pop()!;
    const name = relative(web, file).replaceAll('\\', '/');
    if (files.has(name)) continue;
    files.add(name);
    for (const specifier of runtimeImports(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) {
        const target = resolve(dirname(file), specifier);
        expect(existsSync(target), `${name} imports ${specifier}`).toBe(true);
        queue.push(target);
      } else if (!packages.has(specifier)) {
        packages.set(specifier, name);
      }
    }
  }
  return { files, packages };
}

describe('the public API is isolated from personal state', () => {
  it('its module graph reaches no session store, Neptun module, profile, chat or generator', () => {
    const { files, packages } = graph();
    expect(files.size).toBeGreaterThan(ROUTES.length);
    for (const name of files) for (const pattern of FORBIDDEN_LOCAL) expect(name, `${name} is in the public API's module graph`).not.toMatch(pattern);
    for (const forbidden of FORBIDDEN_PACKAGES) expect(packages.has(forbidden), `${packages.get(forbidden)} imports ${forbidden}`).toBe(false);
  });

  // It loads every public route module, which takes several seconds when the whole workspace runs in parallel
  it('answers every resource and both tools without loading any of them', async () => {
    const { BASE, DOC_TVSZ, get, testApi } = await import('./__fixtures__/fakes.ts');
    // The production wiring is loaded too, without being called: it must not pull them in either
    await import('./server.ts');
    const { api } = testApi();
    const responses = [
      await api.context(get('/api/v1/context?q=Meddig%20lehet%20vizsg%C3%A1ra%20jelentkezni%3F')),
      await api.sources(get('/api/v1/sources')),
      await api.source(get(`/api/v1/sources/${DOC_TVSZ}`), DOC_TVSZ),
      await api.documents(get('/api/v1/documents')),
      await api.document(get(`/api/v1/documents/${DOC_TVSZ}`), DOC_TVSZ),
      await api.tags(get('/api/v1/tags')),
      await api.llms(get('/llms.txt')),
      await api.openapi(get('/openapi.json'))
    ];
    for (const response of responses) expect(response.status).toBe(200);

    const call = (id: number, method: string, params: object) =>
      api.mcp(
        new Request(`${BASE}/api/mcp`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', 'x-forwarded-for': '203.0.113.7' },
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
        })
      );
    const search = await (await call(1, 'tools/call', { name: 'search_university_documents', arguments: { q: 'exam registration' } })).json();
    const list = await (await call(2, 'tools/call', { name: 'list_university_documents', arguments: {} })).json();
    expect(search.result.structuredContent.evidence.sufficient).toBe(true);
    expect(list.result.structuredContent.documents).toHaveLength(2);
    const sources = await (await call(3, 'tools/call', { name: 'list_university_sources', arguments: {} })).json();
    expect(sources.result.structuredContent.sources).toHaveLength(2);

    expect(loaded).toEqual([]);
  }, 30_000);
});
