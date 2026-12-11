import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// The workspace root (code/): the app imports the TypeScript sources of the workspace packages
const workspace = fileURLToPath(new URL('../..', import.meta.url));

const config: NextConfig = {
  // A self-contained server (.next/standalone) with only the files it needs, which the production
  // image of apps/web/Dockerfile copies (architecture.md, Section 11)
  output: 'standalone',
  // The workspace packages are TypeScript sources without a build step: Next.js compiles them
  transpilePackages: ['@rag/db', '@rag/generation', '@rag/ingestion', '@rag/models', '@rag/neptun', '@rag/profile', '@rag/retrieval', '@rag/shared'],
  // The database driver, and the stemmer with its WebAssembly modules, are loaded by Node.js at
  // run time, not bundled
  serverExternalPackages: ['pg', '@prisma/adapter-pg', '@prisma/client', 'multilingual-stemmer'],
  turbopack: { root: workspace },
  outputFileTracingRoot: workspace,
  // Tests are no part of the server: kept out of the standalone output, so the image does not carry
  // them and the workspace's test run does not find them a second time under .next
  outputFileTracingExcludes: { '*': ['**/*.test.ts', '**/*.test.tsx'] },
  poweredByHeader: false,
  // No generated guidance file in the app folder from `next dev`
  agentRules: false,
  reactStrictMode: true,
  experimental: {
    // The request proxy buffers a request body up to this size; uploads of the admin page may be
    // up to 50 MB (lib/request-limits.ts, BODY_LIMITS.upload), the rest is capped far lower there
    proxyClientMaxBodySize: '52mb'
  }
};

export default config;
