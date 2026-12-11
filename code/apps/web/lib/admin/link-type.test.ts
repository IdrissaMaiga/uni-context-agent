import { describe, expect, it } from 'vitest';
import { detectLinkType, typeOfExtension, typeOfMime } from './link-type.ts';

// The type check of a pasted link on a scripted site: no network, a resolver that names a public address

const resolve = async () => ['93.184.216.34'];
const allowedHosts = ['uni-obuda.hu'];

interface Answer {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
}

function site(routes: Record<string, { HEAD?: Answer; GET?: Answer }>, seen: Array<{ method: string; url: string; headers: Record<string, string> }> = []) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    seen.push({ method, url, headers: init?.headers as Record<string, string> });
    const answer = routes[url]?.[method as 'HEAD' | 'GET'];
    if (!answer) return new Response(null, { status: method === 'HEAD' ? 405 : 404 });
    return new Response(method === 'HEAD' ? null : (answer.body ?? ''), { status: answer.status ?? 200, headers: answer.headers ?? {} });
  }) as typeof fetch;
}

const deps = (fetch: typeof globalThis.fetch) => ({ allowedHosts, resolve, fetch, contact: 'admin@example.test' });

describe('the type of a pasted link', () => {
  it('reads the Content-Type of a HEAD answer, with the fetcher user agent', async () => {
    const seen: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
    const fetch = site({ 'https://nik.uni-obuda.hu/tvsz.pdf': { HEAD: { headers: { 'content-type': 'application/pdf' } } } }, seen);
    expect(await detectLinkType('https://nik.uni-obuda.hu/tvsz.pdf', deps(fetch))).toMatchObject({ ok: true, type: 'pdf', kind: 'file' });
    expect(seen[0]).toMatchObject({ method: 'HEAD' });
    expect(seen[0]!.headers['user-agent']).toContain('RagAssistantBot');
    expect(seen[0]!.headers['user-agent']).toContain('admin@example.test');
  });

  it('follows a redirect under the guard and calls an HTML answer a web page', async () => {
    const fetch = site({
      'https://uni-obuda.hu/old': { HEAD: { status: 301, headers: { location: '/new' } } },
      'https://uni-obuda.hu/new': { HEAD: { headers: { 'content-type': 'text/html; charset=utf-8' } } }
    });
    expect(await detectLinkType('https://uni-obuda.hu/old', deps(fetch))).toMatchObject({ ok: true, type: 'web_page', kind: 'page', url: 'https://uni-obuda.hu/new' });
    const away = site({ 'https://uni-obuda.hu/away': { HEAD: { status: 302, headers: { location: 'https://evil.example/' } } } });
    expect(await detectLinkType('https://uni-obuda.hu/away', deps(away))).toMatchObject({ ok: false, reason: 'refused' });
  });

  it('falls back to a ranged GET when HEAD is refused, and reads the signature of a vague answer', async () => {
    const seen: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
    const fetch = site({ 'https://uni-obuda.hu/download?id=7': { GET: { status: 206, headers: { 'content-type': 'application/octet-stream' }, body: '%PDF-1.7\n...' } } }, seen);
    expect(await detectLinkType('https://uni-obuda.hu/download?id=7', deps(fetch))).toMatchObject({ ok: true, type: 'pdf' });
    expect(seen.find(request => request.method === 'GET')!.headers.range).toBe('bytes=0-4095');
  });

  it('takes the extension of a vague answer without a signature, as for a text file', async () => {
    const fetch = site({ 'https://uni-obuda.hu/notes.md': { HEAD: { headers: { 'content-type': 'application/octet-stream' } }, GET: { headers: { 'content-type': 'application/octet-stream' }, body: '# Heading' } } });
    expect(await detectLinkType('https://uni-obuda.hu/notes.md', deps(fetch))).toMatchObject({ ok: true, type: 'text', kind: 'file' });
  });

  it('says in plain words when the address is unreachable or not a supported type', async () => {
    const zip = site({ 'https://uni-obuda.hu/a.zip': { HEAD: { headers: { 'content-type': 'application/zip' } } } });
    expect(await detectLinkType('https://uni-obuda.hu/a.zip', deps(zip))).toMatchObject({ ok: false, reason: 'unsupported' });
    const missing = site({});
    const gone = await detectLinkType('https://uni-obuda.hu/gone', deps(missing));
    expect(gone).toMatchObject({ ok: false, reason: 'unreachable' });
    expect(gone.ok ? '' : gone.detail).toContain('404');
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect(await detectLinkType('https://uni-obuda.hu/x', deps(failing))).toMatchObject({ ok: false, reason: 'unreachable' });
    expect(await detectLinkType('http://10.0.0.1/', deps(site({})))).toMatchObject({ ok: false, reason: 'refused' });
  });

  it('maps MIME types and extensions', () => {
    expect(typeOfMime('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('spreadsheet');
    expect(typeOfMime('text/markdown')).toBe('text');
    expect(typeOfMime('image/png')).toBeNull();
    expect(typeOfExtension('https://uni-obuda.hu/a/b.DOCX')).toBe('word');
    expect(typeOfExtension('https://uni-obuda.hu/a/')).toBeNull();
  });
});
