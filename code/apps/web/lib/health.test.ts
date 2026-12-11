import { describe, expect, it } from 'vitest';
import { cachedProbe, checkHealth, isLocalAddress, probeProvider, providerModelsUrl, publicHealth, type HealthProbes } from './health.ts';

// The health report with every probe injected: no database, no network

const probes = (overrides: Partial<HealthProbes> = {}): HealthProbes => ({
  database: async () => 1,
  index: async () => ({ chunkConfiguration: 'structure-512-64', generation: 3 }),
  loadedGenerations: () => ({ chat: 3, publicApi: null }),
  sessionStore: () => ({ neptunLinks: 2, personalTexts: 0, profileFacts: 0 }),
  provider: async () => ({ httpStatus: 200 }),
  fetcher: async () => ({ status: 'succeeded', startedAt: new Date('2026-10-19T06:00:00Z'), finishedAt: new Date('2026-10-19T06:01:00Z') }),
  ...overrides
});

const hang = () => new Promise<never>(() => {});

describe('health', () => {
  it('reports every part when all answer', async () => {
    const report = await checkHealth(probes());
    expect(report).toMatchObject({
      status: 'ok',
      database: { status: 'ok' },
      index: { status: 'ok', chunkConfiguration: 'structure-512-64', generation: 3, loadedGeneration: 3, loadedBy: { chat: 3, publicApi: null }, matches: true },
      sessionStore: { neptunLinks: 2, personalTexts: 0, profileFacts: 0 },
      provider: { status: 'reachable', httpStatus: 200 },
      fetcher: { status: 'succeeded', startedAt: '2026-10-19T06:00:00.000Z', finishedAt: '2026-10-19T06:01:00.000Z' }
    });
    expect(report.database).toHaveProperty('latencyMs', expect.any(Number));
    expect(report.provider).toHaveProperty('latencyMs', expect.any(Number));
  });

  it('tells a stale, unloaded, unbuilt, unconfigured or unknown index apart', async () => {
    const index = async (generation: number) => ({ chunkConfiguration: 'structure-512-64', generation });
    expect((await checkHealth(probes({ index: () => index(4), loadedGenerations: () => ({ chat: 3, publicApi: null }) }))).index).toMatchObject({ status: 'stale', generation: 4, loadedGeneration: 3, matches: false });
    expect((await checkHealth(probes({ loadedGenerations: () => ({ chat: null, publicApi: null }) }))).index).toMatchObject({ status: 'not_loaded', generation: 3, loadedGeneration: null, matches: false });
    expect((await checkHealth(probes({ index: () => index(0), loadedGenerations: () => ({ chat: null, publicApi: null }) }))).index).toMatchObject({ status: 'not_built', generation: 0, matches: false });
    expect((await checkHealth(probes({ index: async () => null }))).index).toEqual({ status: 'not_configured', chunkConfiguration: null, generation: null, loadedGeneration: 3, loadedBy: { chat: 3, publicApi: null }, matches: false });
    expect((await checkHealth(probes({ index: hang }), 20)).index).toMatchObject({ status: 'unknown', chunkConfiguration: null, generation: null });
  });

  it('skips the provider probe without a key, and reports a failing or slow provider as unreachable', async () => {
    expect((await checkHealth(probes({ provider: null }))).provider).toEqual({ status: 'not_configured' });
    expect((await checkHealth(probes({ provider: async () => Promise.reject(new Error('fetch failed')) }))).provider).toMatchObject({ status: 'unreachable' });
    expect((await checkHealth(probes({ provider: hang }), 20)).provider).toMatchObject({ status: 'unreachable' });
  });

  it('reports a failing or hanging database as unavailable, without the error text, and the rest still', async () => {
    const failed = await checkHealth(
      probes({
        database: async () => {
          throw new Error('connect ECONNREFUSED postgresql://rag:secret@127.0.0.1:5433/rag');
        }
      })
    );
    expect(failed).toMatchObject({ status: 'unavailable', database: { status: 'unavailable' }, sessionStore: { neptunLinks: 2, personalTexts: 0, profileFacts: 0 }, provider: { status: 'reachable' } });
    expect(JSON.stringify(failed)).not.toContain('secret');
    expect(await checkHealth(probes({ database: hang }), 20)).toMatchObject({ status: 'unavailable', database: { status: 'unavailable' } });
  });

  it('reports the fetcher as null without a run, after a failed probe, and the status of the latest run otherwise', async () => {
    expect((await checkHealth(probes({ fetcher: async () => null }))).fetcher).toBeNull();
    expect((await checkHealth(probes({ fetcher: async () => Promise.reject(new Error('down')) }))).fetcher).toBeNull();
    const running = await checkHealth(probes({ fetcher: async () => ({ status: 'running', startedAt: new Date('2026-10-19T06:00:00Z'), finishedAt: null }) }));
    expect(running.fetcher).toEqual({ status: 'running', startedAt: '2026-10-19T06:00:00.000Z', finishedAt: null });
  });

  it('probes the models list of the configured base URL with no key and no body', async () => {
    expect(providerModelsUrl(undefined)).toBe('https://openrouter.ai/api/v1/models');
    expect(providerModelsUrl('https://proxy.example/v1/')).toBe('https://proxy.example/v1/models');
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response('{"data":[]}', { status: 200 });
    }) as typeof fetch;
    expect(await probeProvider('https://openrouter.ai/api/v1/models', 1000, fetchImpl)).toEqual({ httpStatus: 200 });
    expect(calls[0]?.url).toBe('https://openrouter.ai/api/v1/models');
    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.init?.body).toBeUndefined();
    expect(JSON.stringify(calls[0]?.init?.headers).toLowerCase()).not.toContain('authorization');
  });

  // Audit round 2, item 20: the index is reported as loaded by whichever service loaded it
  it('reads the loaded generation from the chat or the public API, and reports a stale one', async () => {
    const at = (chat: number | null, publicApi: number | null) => checkHealth(probes({ loadedGenerations: () => ({ chat, publicApi }) }));
    expect((await at(null, 3)).index).toMatchObject({ status: 'ok', loadedGeneration: 3, loadedBy: { chat: null, publicApi: 3 }, matches: true });
    expect((await at(3, 3)).index).toMatchObject({ status: 'ok', matches: true });
    expect((await at(3, 2)).index).toMatchObject({ status: 'stale', loadedGeneration: 2, matches: false });
  });

  it('reports warnings, and a warning probe that fails as such', async () => {
    expect((await checkHealth(probes())).warnings).toEqual([]);
    expect((await checkHealth(probes({ warnings: async () => ['cosine threshold not calibrated'] }))).warnings).toEqual(['cosine threshold not calibrated']);
    expect((await checkHealth(probes({ warnings: async () => Promise.reject(new Error('x')) }))).warnings).toEqual(['the warnings could not be read']);
  });

  // Audit round 2, D16: one outbound probe a minute, and a minimal body for anonymous callers
  it('probes the provider at most once a minute and shares the outcome, failure included', async () => {
    let clock = 0;
    let calls = 0;
    let fail = false;
    const probe = cachedProbe(
      async () => {
        calls++;
        if (fail) throw new Error('down');
        return { httpStatus: 200 };
      },
      60_000,
      () => clock
    );
    const [a, b] = await Promise.all([probe(), probe()]);
    expect(calls).toBe(1);
    expect(a).toBe(b);
    expect(a.checkedAt?.getTime()).toBe(0);
    clock = 59_999;
    await probe();
    expect(calls).toBe(1);
    clock = 60_000;
    fail = true;
    await expect(probe()).rejects.toThrow('down');
    await expect(probe()).rejects.toThrow('down');
    expect(calls).toBe(2);
    const report = await checkHealth(probes({ provider: probe }));
    expect(report.provider).toMatchObject({ status: 'unreachable' });
    expect(calls).toBe(2);
  });

  it('gives anonymous callers the status alone, and the full report only to local addresses', async () => {
    const report = await checkHealth(probes());
    expect(publicHealth(report)).toEqual({ status: 'ok' });
    for (const address of ['127.0.0.1', '::1', '0:0:0:0::/64', '10.1.2.3', '172.18.0.1', '192.168.1.5', 'fd12:3456:789a:1::/64']) expect(isLocalAddress(address), address).toBe(true);
    for (const address of ['203.0.113.7', '172.32.0.1', '8.8.8.8', '2001:db8:1:2::/64', 'unknown']) expect(isLocalAddress(address), address).toBe(false);
  });
});
