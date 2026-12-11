import { describe, expect, it } from 'vitest';
import { DEFAULT_NEPTUN_BASE_URL, loadNeptunBaseUrl, loadNeptunMode } from './config.ts';

describe('NEPTUN_MODE', () => {
  it('defaults to the live adapter, accepts the simulator for the tests, and refuses any other value with a message that names it', () => {
    expect(loadNeptunMode({})).toBe('live');
    expect(loadNeptunMode({ NEPTUN_MODE: '' })).toBe('live');
    expect(loadNeptunMode({ NEPTUN_MODE: ' simulator ' })).toBe('simulator');
    expect(() => loadNeptunMode({ NEPTUN_MODE: 'simulater' })).toThrow(/NEPTUN_MODE is "simulater".*live or simulator/);
  });
});

describe('NEPTUN_BASE_URL', () => {
  it('defaults to the Óbuda student web, ends with a slash, and refuses anything but https', () => {
    expect(loadNeptunBaseUrl({})).toBe(DEFAULT_NEPTUN_BASE_URL);
    expect(loadNeptunBaseUrl({ NEPTUN_BASE_URL: 'https://neptun.example.hu/ujhallgato/api' })).toBe('https://neptun.example.hu/ujhallgato/api/');
    expect(() => loadNeptunBaseUrl({ NEPTUN_BASE_URL: 'http://neptun.example.hu/' })).toThrow(/https/);
  });
});
