import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readProjectEnv } from './config.ts';

// Audit round 2, D5 and item 21: the variables of the public API are read like every other
// configuration variable, from the env file with the process environment taking precedence

describe('project env', () => {
  it('reads the PUBLIC_ variables of the public API, and the process environment wins', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rag-env-'));
    const file = join(dir, '.env');
    writeFileSync(file, ['PUBLIC_RATE_LIMIT=5/minute', 'PUBLIC_DAILY_MODEL_CALLS=10', 'PUBLIC_BASE_URL=https://file.example', 'UNRELATED_SECRET=x'].join('\n'));
    const env = readProjectEnv(file, { PUBLIC_BASE_URL: 'https://process.example', PUBLIC_API_SUNSET: '2027-06-30' });
    expect(env.PUBLIC_RATE_LIMIT).toBe('5/minute');
    expect(env.PUBLIC_DAILY_MODEL_CALLS).toBe('10');
    expect(env.PUBLIC_BASE_URL).toBe('https://process.example');
    expect(env.PUBLIC_API_SUNSET).toBe('2027-06-30');
    expect(env).not.toHaveProperty('UNRELATED_SECRET');
  });
});
