import { createLinkStore, createNeptunLiveAdapter, createNeptunSimulator, type LinkStore, type NeptunPort } from '@rag/neptun';
import { loadNeptunBaseUrl, loadNeptunMode, readProjectEnv } from '@rag/shared';

// The Neptun module of the process (architecture.md, Sections 8.2 and 8.3): one port and one
// in-process link store, kept on globalThis so that a reload in development does not drop them.
// NEPTUN_MODE selects the implementation: the live adapter over the student web is the default
// (student's decision of Thu 22 Oct 2026: real Neptun data everywhere a user sees them), and the
// simulator exists for the automated tests only. Any other value stops the start-up
// (instrumentation.ts) and fails here, instead of silently running without the Neptun tools.

const holder = globalThis as typeof globalThis & { ragNeptun?: { port: NeptunPort; links: LinkStore } };

export function neptun(): { port: NeptunPort; links: LinkStore } {
  if (!holder.ragNeptun) {
    const env = readProjectEnv();
    holder.ragNeptun = {
      port: loadNeptunMode(env) === 'live' ? createNeptunLiveAdapter({ baseUrl: loadNeptunBaseUrl(env) }) : createNeptunSimulator(),
      links: createLinkStore()
    };
  }
  return holder.ragNeptun;
}
