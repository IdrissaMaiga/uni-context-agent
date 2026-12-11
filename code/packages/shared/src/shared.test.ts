import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BlockSchema, blockText, isGeneratorConfigured, isOcrConfigured, loadDatabaseUrl, loadGeneratorConfig, loadOcrConfig, loadOpenRouterConfig, normaliseText, PROJECT_ENV_FILE, readProjectEnv, tidyText } from './index.ts';

describe('normaliseText', () => {
  it('applies NFKC, dehyphenates line breaks, collapses whitespace and casefolds', () => {
    expect(normaliseText('A Hallga-\ntók   ﬁzetési\tkötelezettsége')).toBe('a hallgatók fizetési kötelezettsége');
  });

  it('keeps hyphens that are not line breaks and before capitals', () => {
    expect(normaliseText('Neptun-kód')).toBe('neptun-kód');
    expect(normaliseText('Neptun-\nRendszer')).toBe('neptun- rendszer');
  });

  it('removes soft hyphens and composes accents', () => {
    expect(normaliseText('vizs\u00ADga')).toBe('vizsga');
    expect(normaliseText('ha\u0301zi')).toBe('házi');
  });

  it('is idempotent', () => {
    const once = normaliseText('  Félév  ﬁ  45. §  ');
    expect(normaliseText(once)).toBe(once);
  });
});

describe('tidyText', () => {
  it('cleans whitespace and Unicode but keeps case', () => {
    expect(tidyText('  Tanulmányi\u00A0 Osztály\n')).toBe('Tanulmányi Osztály');
  });
});

describe('blocks', () => {
  it('validates blocks and rejects invalid ones', () => {
    expect(BlockSchema.parse({ type: 'heading', level: 2, text: 'A', page: 3 })).toBeTruthy();
    expect(() => BlockSchema.parse({ type: 'heading', level: 5, text: 'A', page: 3 })).toThrow();
    expect(() => BlockSchema.parse({ type: 'paragraph', text: '', page: null })).toThrow();
    expect(() => BlockSchema.parse({ type: 'table_row', cells: [], page: null })).toThrow();
  });

  it('gives table rows a plain-text form', () => {
    expect(blockText({ type: 'table_row', cells: ['Mon', '9-12'], page: null })).toBe('Mon | 9-12');
  });
});

describe('configuration', () => {
  it('loads the OpenRouter configuration with the default base URL', () => {
    expect(loadOpenRouterConfig({ OPENROUTER_API_KEY: 'sk-or-x', OPENROUTER_BASE_URL: '' }))
      .toEqual({ apiKey: 'sk-or-x', baseURL: 'https://openrouter.ai/api/v1' });
  });

  it('configures OCR on OpenRouter by default, with a pinned provider required', () => {
    expect(() => loadOpenRouterConfig({})).toThrow();
    expect(isOcrConfigured({})).toBe(false);
    expect(() => loadOcrConfig({ OPENROUTER_API_KEY: 'k', OCR_MODEL: 'google/gemma-4-31b-it' })).toThrow();
    expect(loadOcrConfig({ OPENROUTER_API_KEY: 'k', OCR_MODEL: 'm', OCR_PROVIDER: 'p' })).toEqual({
      backend: 'openrouter', apiKey: 'k', baseURL: 'https://openrouter.ai/api/v1', model: 'm', provider: 'p'
    });
  });

  it('configures OCR on a local OpenAI-compatible server without OpenRouter or a provider', () => {
    const env = { OCR_BACKEND: 'openai-compatible', OCR_BASE_URL: 'http://localhost:11434/v1', OCR_MODEL: 'gemma3:27b' };
    expect(isOcrConfigured(env)).toBe(true);
    expect(loadOcrConfig(env)).toEqual({ backend: 'openai-compatible', baseURL: 'http://localhost:11434/v1', model: 'gemma3:27b' });
    expect(loadOcrConfig({ ...env, OCR_API_KEY: 'local-key' })).toMatchObject({ apiKey: 'local-key' });
    expect(() => loadOcrConfig({ ...env, OCR_BASE_URL: undefined })).toThrow();
    expect(() => loadOcrConfig({ ...env, OCR_BACKEND: 'ollama-native' })).toThrow();
  });

  it('leaves the generator unconfigured until a model is named, and pins its provider on OpenRouter', () => {
    expect(isGeneratorConfigured({ OPENROUTER_API_KEY: 'k' })).toBe(false);
    expect(isGeneratorConfigured({ GENERATOR_MODEL: '' })).toBe(false);
    expect(() => loadGeneratorConfig({ OPENROUTER_API_KEY: 'k', GENERATOR_MODEL: 'm' })).toThrow();
    expect(loadGeneratorConfig({ OPENROUTER_API_KEY: 'k', GENERATOR_MODEL: 'm', GENERATOR_PROVIDER: 'p' })).toEqual({
      backend: 'openrouter', apiKey: 'k', baseURL: 'https://openrouter.ai/api/v1', model: 'm', provider: 'p'
    });
  });

  it('configures the generator on a local OpenAI-compatible server without OpenRouter or a provider', () => {
    const env = { GENERATOR_BACKEND: 'openai-compatible', GENERATOR_BASE_URL: 'http://localhost:8080/v1', GENERATOR_MODEL: 'qwen3-32b' };
    expect(isGeneratorConfigured(env)).toBe(true);
    expect(loadGeneratorConfig(env)).toEqual({ backend: 'openai-compatible', baseURL: 'http://localhost:8080/v1', model: 'qwen3-32b' });
    expect(loadGeneratorConfig({ ...env, GENERATOR_API_KEY: 'local' })).toMatchObject({ apiKey: 'local' });
    expect(() => loadGeneratorConfig({ ...env, GENERATOR_BASE_URL: undefined })).toThrow();
  });

  it('reads only its own variables from the project env file, with the shell taking precedence', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'rag-env-')), '.env');
    writeFileSync(file, 'CLOUDFLARE_API_KEY=secret\nOPENROUTER_API_KEY="sk-or-file"\nOCR_MODEL=file-model\nOCR_PROVIDER=file-provider\n');

    expect(readProjectEnv(file, {})).toEqual({
      OPENROUTER_API_KEY: 'sk-or-file',
      OPENROUTER_BASE_URL: undefined,
      OCR_BACKEND: undefined,
      OCR_MODEL: 'file-model',
      OCR_PROVIDER: 'file-provider',
      OCR_BASE_URL: undefined,
      OCR_API_KEY: undefined,
      GENERATOR_BACKEND: undefined,
      GENERATOR_MODEL: undefined,
      GENERATOR_PROVIDER: undefined,
      GENERATOR_BASE_URL: undefined,
      GENERATOR_API_KEY: undefined,
      DATABASE_URL: undefined,
      FILES_DIR: undefined,
      NEPTUN_MODE: undefined,
      JWT_SECRET: undefined,
      REGISTRATION_DOMAINS: undefined
    });
    expect(readProjectEnv(file, { OCR_MODEL: 'shell-model' }).OCR_MODEL).toBe('shell-model');
    // An empty variable in the shell still wins: it switches OCR off
    expect(isOcrConfigured(readProjectEnv(file, { OCR_MODEL: '' }))).toBe(false);
    expect(readProjectEnv(join(tmpdir(), 'missing', '.env'), { OPENROUTER_API_KEY: 'k' }).OPENROUTER_API_KEY).toBe('k');
  });

  it('requires a database URL', () => {
    expect(loadDatabaseUrl({ DATABASE_URL: 'postgresql://rag:pw@127.0.0.1:5433/rag' })).toBe('postgresql://rag:pw@127.0.0.1:5433/rag');
    expect(() => loadDatabaseUrl({})).toThrow();
    expect(() => loadDatabaseUrl({ DATABASE_URL: ' ' })).toThrow();
  });

  it('points at .env in the code workspace', () => {
    expect(PROJECT_ENV_FILE).toBe(resolve(import.meta.dirname, '../../../.env'));
  });
});
