import { describe, expect, it } from 'vitest';
import { csrfTokenFromCookie, fetchWithSession, type SessionClient } from './client.ts';

// The session-aware fetch of the pages, with an injected client: no browser, no server

type Answer = () => Response | Promise<Response>;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': status < 400 ? 'application/json' : 'application/problem+json' } });
const sessionProblem = () => json(401, { type: 'about:blank', title: 'Unauthorised', status: 401, detail: 'A valid session is required.' });
const neptunProblem = () => json(401, { type: 'about:blank', title: 'Neptun refused the login', status: 401 });
const rotated = () => json(200, { expiresAt: '2026-10-19T22:00:00.000Z' });

function harness(answers: Record<string, Answer[]>) {
  const calls: Array<{ path: string; csrf: string | null }> = [];
  let logins = 0;
  const client: SessionClient = {
    fetch: async (input, init) => {
      const path = String(input);
      calls.push({ path, csrf: new Headers(init?.headers).get('x-csrf-token') });
      const answer = answers[path]?.shift();
      if (!answer) throw new Error(`no answer left for ${path}`);
      return answer();
    },
    csrf: () => 'token-of-this-browser',
    toLogin: () => {
      logins += 1;
    }
  };
  const paths = () => calls.map(call => call.path);
  return { client, calls, paths, logins: () => logins };
}

describe('fetch with the session', () => {
  it('passes an accepted response through without touching the session', async () => {
    const { client, paths } = harness({ '/api/conversations': [() => json(200, { conversations: [] })] });
    const response = await fetchWithSession('/api/conversations', undefined, client);
    expect(response.status).toBe(200);
    expect(paths()).toEqual(['/api/conversations']);
  });

  it('rotates the session once and sends the request again when the session check refused it', async () => {
    const { client, paths, calls } = harness({
      '/api/conversations': [sessionProblem, () => json(200, { conversations: [] })],
      '/api/auth/refresh': [rotated]
    });
    const response = await fetchWithSession('/api/conversations', { headers: { accept: 'application/json' } }, client);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ conversations: [] });
    expect(paths()).toEqual(['/api/conversations', '/api/auth/refresh', '/api/conversations']);
    expect(calls[1]?.csrf).toBe('token-of-this-browser');
  });

  it('shares one rotation among requests refused together', async () => {
    let release: (response: Response) => void = () => undefined;
    const gate = new Promise<Response>(resolve => (release = resolve));
    const { client, paths, logins } = harness({
      '/api/profile': [sessionProblem, () => json(200, { version: 2 })],
      '/api/profile/modules': [sessionProblem, () => json(200, { modules: [] })],
      '/api/auth/refresh': [() => gate]
    });
    const first = fetchWithSession('/api/profile', undefined, client);
    const second = fetchWithSession('/api/profile/modules', undefined, client);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(paths().filter(path => path === '/api/auth/refresh')).toHaveLength(1);
    release(rotated());
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect(paths().filter(path => path === '/api/auth/refresh')).toHaveLength(1);
    expect(logins()).toBe(0);
  });

  it('treats a rotation another request has just made as done', async () => {
    const { client, paths } = harness({
      '/api/profile/context': [sessionProblem, () => json(200, { facts: [] })],
      '/api/auth/refresh': [() => json(409, { type: 'about:blank', title: 'Conflict', status: 409 })]
    });
    expect((await fetchWithSession('/api/profile/context', undefined, client)).status).toBe(200);
    expect(paths()).toEqual(['/api/profile/context', '/api/auth/refresh', '/api/profile/context']);
  });

  it('leaves a 401 of another kind to the caller', async () => {
    const { client, paths, logins } = harness({ '/api/profile/modules/neptun/link': [neptunProblem] });
    const response = await fetchWithSession('/api/profile/modules/neptun/link', { method: 'POST' }, client);
    expect(response.status).toBe(401);
    expect(((await response.json()) as { title: string }).title).toBe('Neptun refused the login');
    expect(paths()).toEqual(['/api/profile/modules/neptun/link']);
    expect(logins()).toBe(0);
  });

  it('sends the browser to the login page when the session cannot be rotated', async () => {
    const ended = harness({
      '/api/conversations': [sessionProblem],
      '/api/auth/refresh': [() => json(401, { type: 'about:blank', title: 'Unauthorised', status: 401, detail: 'The session has ended.' })]
    });
    const response = await fetchWithSession('/api/conversations', undefined, ended.client);
    expect(response.status).toBe(401);
    expect(ended.paths()).toEqual(['/api/conversations', '/api/auth/refresh']);
    expect(ended.logins()).toBe(1);

    const failed = harness({ '/api/conversations': [sessionProblem] });
    expect((await fetchWithSession('/api/conversations', undefined, failed.client)).status).toBe(401);
    expect(failed.logins()).toBe(1);
  });

  it('reads the CSRF token from the cookie string of the page', () => {
    expect(csrfTokenFromCookie('a=1; rag_csrf=abc_-XYZ; b=2')).toBe('abc_-XYZ');
    expect(csrfTokenFromCookie('rag_csrf=')).toBeNull();
    expect(csrfTokenFromCookie('')).toBeNull();
  });
});
