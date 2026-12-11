import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { z } from 'zod';

// Model configuration comes from the env file of the code workspace, code/.env, never from the
// repository (docs/architecture.md, Section 9). Every adapter takes its endpoint and model id from configuration,
// so a local OpenAI-compatible server (Ollama, llama.cpp, vLLM) can replace OpenRouter later
// without a code change (Sections 3.5 and 7.1).

const nonEmpty = z.string().trim().min(1);
export const OPENROUTER_URL = 'https://openrouter.ai/api/v1';

export const OpenRouterConfigSchema = z.object({
  apiKey: nonEmpty,
  baseURL: z.url().default(OPENROUTER_URL)
});

export const ModelRefSchema = z.object({
  // OpenRouter model id, e.g. "google/gemma-4-31b-it"
  model: nonEmpty,
  // Upstream endpoint slug the request is pinned to, e.g. "crusoe/bf16", or a comma-separated list
  // tried in order (Section 7.7)
  provider: nonEmpty
});

// The OCR model, on OpenRouter (routing policy and pinned provider) or on a local
// OpenAI-compatible server, where nothing leaves the machine and no routing applies
export const OcrConfigSchema = z.discriminatedUnion('backend', [
  z.object({
    backend: z.literal('openrouter'),
    apiKey: nonEmpty,
    baseURL: z.url().default(OPENROUTER_URL),
    model: nonEmpty,
    provider: nonEmpty
  }),
  z.object({
    backend: z.literal('openai-compatible'),
    // e.g. "http://localhost:11434/v1" for Ollama, "http://localhost:8080/v1" for llama.cpp
    baseURL: z.url(),
    apiKey: nonEmpty.optional(),
    model: nonEmpty
  })
]);

// The generator that answers document and personal questions (Section 7.1), on the same two
// backends as OCR. It is chosen in week 8; until GENERATOR_MODEL is set, nothing is generated.
export const GeneratorConfigSchema = z.discriminatedUnion('backend', [
  z.object({
    backend: z.literal('openrouter'),
    apiKey: nonEmpty,
    baseURL: z.url().default(OPENROUTER_URL),
    model: nonEmpty,
    provider: nonEmpty
  }),
  z.object({
    backend: z.literal('openai-compatible'),
    baseURL: z.url(),
    apiKey: nonEmpty.optional(),
    model: nonEmpty
  })
]);

export type OpenRouterConfig = z.infer<typeof OpenRouterConfigSchema>;
export type ModelRef = z.infer<typeof ModelRefSchema>;
export type OcrConfig = z.infer<typeof OcrConfigSchema>;
export type GeneratorConfig = z.infer<typeof GeneratorConfigSchema>;

type Env = Record<string, string | undefined>;

// code/packages/shared/src -> code/.env. Built from the path of this file rather than with
// new URL('../../../.env', import.meta.url), which bundlers (Next.js) turn into an asset reference.
export const PROJECT_ENV_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env');

// The only variables the code reads. The env file also holds unrelated secrets
// (Cloudflare, VPS), which are not loaded.
export const CONFIG_KEYS = [
  'OPENROUTER_API_KEY',
  'OPENROUTER_BASE_URL',
  'OCR_BACKEND',
  'OCR_MODEL',
  'OCR_PROVIDER',
  'OCR_BASE_URL',
  'OCR_API_KEY',
  'GENERATOR_BACKEND',
  'GENERATOR_MODEL',
  'GENERATOR_PROVIDER',
  'GENERATOR_BASE_URL',
  'GENERATOR_API_KEY',
  'DATABASE_URL',
  'FILES_DIR',
  'NEPTUN_MODE',
  'NEPTUN_BASE_URL',
  'JWT_SECRET',
  'REGISTRATION_DOMAINS',
  'FETCH_ALLOWED_HOSTS',
  // The public API of Section 6.6: the limits per address and the daily model-call cap, the
  // address its documents name, and the Deprecation and Sunset announcement of its version
  'PUBLIC_RATE_LIMIT',
  'PUBLIC_DAILY_MODEL_CALLS',
  'PUBLIC_BASE_URL',
  'PUBLIC_API_DEPRECATION',
  'PUBLIC_API_SUNSET',
  'PUBLIC_API_DEPRECATION_LINK'
] as const;

export type ConfigKey = (typeof CONFIG_KEYS)[number];

// Reads the configuration variables from the project env file. A variable set in the process
// environment takes precedence over the file, even when empty: OCR_MODEL= in the shell turns OCR off.
export function readProjectEnv(file: string = PROJECT_ENV_FILE, env: Env = process.env): Env {
  // The ignore comments keep the Next.js build from tracing the whole workspace (and this file)
  // into its output: the path is known only at run time
  const fromFile: Env = existsSync(/*turbopackIgnore: true*/ file) ? parseEnv(readFileSync(/*turbopackIgnore: true*/ file, 'utf8')) : {};
  return Object.fromEntries(CONFIG_KEYS.map(key => [key, env[key] !== undefined ? env[key] : fromFile[key]]));
}

export function loadOpenRouterConfig(env: Env = readProjectEnv()): OpenRouterConfig {
  return OpenRouterConfigSchema.parse({
    apiKey: env.OPENROUTER_API_KEY,
    baseURL: env.OPENROUTER_BASE_URL || undefined
  });
}

// OCR is configured when OCR_MODEL is set; OCR_BACKEND defaults to openrouter
export function isOcrConfigured(env: Env = readProjectEnv()): boolean {
  return Boolean(env.OCR_MODEL);
}

export function loadOcrConfig(env: Env = readProjectEnv()): OcrConfig {
  const backend = env.OCR_BACKEND || 'openrouter';
  if (backend === 'openai-compatible') {
    return OcrConfigSchema.parse({
      backend,
      baseURL: env.OCR_BASE_URL,
      apiKey: env.OCR_API_KEY || undefined,
      model: env.OCR_MODEL
    });
  }
  return OcrConfigSchema.parse({
    backend,
    apiKey: env.OPENROUTER_API_KEY,
    baseURL: env.OPENROUTER_BASE_URL || undefined,
    model: env.OCR_MODEL,
    provider: env.OCR_PROVIDER
  });
}

// The generator is configured when GENERATOR_MODEL is set; GENERATOR_BACKEND defaults to openrouter
export function isGeneratorConfigured(env: Env = readProjectEnv()): boolean {
  return Boolean(env.GENERATOR_MODEL);
}

// Why a generator that GENERATOR_MODEL names cannot be built, naming the variable that is missing or
// wrong; null when it can be built or none is configured. For the server log and the operator: the
// student-facing answer never names an environment variable.
export function generatorConfigProblem(env: Env = readProjectEnv()): string | null {
  if (!isGeneratorConfigured(env)) return null;
  const backend = env.GENERATOR_BACKEND || 'openrouter';
  if (backend === 'openai-compatible') {
    if (!env.GENERATOR_BASE_URL?.trim()) return 'GENERATOR_BASE_URL is empty while GENERATOR_BACKEND=openai-compatible names a local server';
  } else if (backend === 'openrouter') {
    if (!env.GENERATOR_PROVIDER?.trim()) return 'GENERATOR_PROVIDER is empty while GENERATOR_MODEL is set: name the upstream endpoint, or the comma-separated list of endpoints (Section 7.7)';
    if (!env.OPENROUTER_API_KEY?.trim()) return 'OPENROUTER_API_KEY is empty while GENERATOR_MODEL is set';
  } else {
    return `GENERATOR_BACKEND is "${backend}", which is neither openrouter nor openai-compatible`;
  }
  const parsed = GeneratorConfigSchema.safeParse(
    backend === 'openai-compatible'
      ? { backend, baseURL: env.GENERATOR_BASE_URL, apiKey: env.GENERATOR_API_KEY || undefined, model: env.GENERATOR_MODEL }
      : { backend, apiKey: env.OPENROUTER_API_KEY, baseURL: env.OPENROUTER_BASE_URL || undefined, model: env.GENERATOR_MODEL, provider: env.GENERATOR_PROVIDER }
  );
  if (parsed.success) return null;
  const field = String(parsed.error.issues[0]?.path[0] ?? '');
  const variable = field === 'baseURL' ? (backend === 'openai-compatible' ? 'GENERATOR_BASE_URL' : 'OPENROUTER_BASE_URL') : field === 'apiKey' ? 'GENERATOR_API_KEY' : 'GENERATOR_MODEL';
  return `${variable} is not valid for the generator: ${parsed.error.issues[0]?.message ?? 'invalid'}`;
}

export function loadGeneratorConfig(env: Env = readProjectEnv()): GeneratorConfig {
  const backend = env.GENERATOR_BACKEND || 'openrouter';
  if (backend === 'openai-compatible') {
    return GeneratorConfigSchema.parse({
      backend,
      baseURL: env.GENERATOR_BASE_URL,
      apiKey: env.GENERATOR_API_KEY || undefined,
      model: env.GENERATOR_MODEL
    });
  }
  return GeneratorConfigSchema.parse({
    backend,
    apiKey: env.OPENROUTER_API_KEY,
    baseURL: env.OPENROUTER_BASE_URL || undefined,
    model: env.GENERATOR_MODEL,
    provider: env.GENERATOR_PROVIDER
  });
}

// The PostgreSQL connection string of the one database (Section 3.4): on the laptop it points at
// the SSH tunnel to the server, in the Compose project at the database container
export function loadDatabaseUrl(env: Env = readProjectEnv()): string {
  return nonEmpty.parse(env.DATABASE_URL);
}

// NEPTUN_MODE selects the Neptun port of the web application (architecture.md, Sections 8.3 and
// 8.4): the live adapter over the student web, the default since Thu 22 Oct 2026 (student's
// decision: real Neptun data everywhere a user or the thesis sees them), or the simulator, which
// only the automated tests use. Any other value is a typing error in the environment, and it
// stops the start-up with this message instead of silently running without the Neptun tools.
export const NEPTUN_MODES = ['live', 'simulator'] as const;
export type NeptunMode = (typeof NEPTUN_MODES)[number];

export function loadNeptunMode(env: Env = readProjectEnv()): NeptunMode {
  const value = env.NEPTUN_MODE?.trim() || 'live';
  if (!(NEPTUN_MODES as readonly string[]).includes(value)) {
    throw new Error(`NEPTUN_MODE is "${value}", which is not a mode: set it to live or simulator, or leave it empty for live`);
  }
  return value as NeptunMode;
}

// NEPTUN_BASE_URL: the student web the live adapter reads, the Óbuda instance by default; another
// Neptun instance is the same API under another address
export const DEFAULT_NEPTUN_BASE_URL = 'https://neptun.uni-obuda.hu/ujhallgato/api/';

export function loadNeptunBaseUrl(env: Env = readProjectEnv()): string {
  const value = env.NEPTUN_BASE_URL?.trim() || DEFAULT_NEPTUN_BASE_URL;
  if (!/^https:\/\//u.test(value)) throw new Error('NEPTUN_BASE_URL must be an https address of a Neptun student web API');
  return value.endsWith('/') ? value : `${value}/`;
}
