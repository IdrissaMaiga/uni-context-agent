import { describe, expect, it } from 'vitest';
import { DEFAULT_PUBLIC_BASE_URL, deprecationHeaders, loadPublicConfig } from './config.ts';

describe('public API configuration', () => {
  it('reads the PUBLIC_ variables and falls back to the defaults', () => {
    expect(loadPublicConfig({})).toMatchObject({ dailyModelCalls: 2000, baseUrl: DEFAULT_PUBLIC_BASE_URL, deprecation: null });
    const config = loadPublicConfig({ PUBLIC_RATE_LIMIT: '5/minute', PUBLIC_DAILY_MODEL_CALLS: '10', PUBLIC_BASE_URL: 'https://api.example/' });
    expect(config.perIp).toEqual([{ name: 'minute', limit: 5, windowSeconds: 60 }]);
    expect(config).toMatchObject({ dailyModelCalls: 10, baseUrl: 'https://api.example' });
  });

  it('reads the announcement of the end of the version and refuses what it cannot read', () => {
    const config = loadPublicConfig({ PUBLIC_API_SUNSET: '2027-06-30' });
    expect(deprecationHeaders(config.deprecation)).toEqual({ Sunset: 'Wed, 30 Jun 2027 00:00:00 GMT' });
    expect(() => loadPublicConfig({ PUBLIC_API_SUNSET: 'next summer' })).toThrow(/PUBLIC_API_SUNSET/);
    expect(() => loadPublicConfig({ PUBLIC_API_DEPRECATION: '2027-06-30', PUBLIC_API_SUNSET: '2027-01-01' })).toThrow(/before/);
    expect(() => loadPublicConfig({ PUBLIC_API_DEPRECATION: '2027-01-01', PUBLIC_API_DEPRECATION_LINK: 'javascript:alert(1)' })).toThrow(/LINK/);
  });
});
