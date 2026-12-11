import type { ToolSet } from 'ai';
import type { ModuleId, ProfileModule } from './module.ts';

// The module registry (architecture.md, Section 8.5): the modules of the profile in the order the
// page lists them, the active ones first. It answers which modules a session has linked, gathers
// their tool definitions for the agent, and unlinks them all at logout.

export interface ModuleRegistry {
  list(): readonly ProfileModule[];
  get(id: ModuleId): ProfileModule | null;
  // The modules with a live link in the session
  linked(sid: string): ProfileModule[];
  // The tool definitions of every linked module
  tools(sid: string): ToolSet;
  // At logout: every link of the session ends. Every module is unlinked even when another fails;
  // the failures are thrown together afterwards
  unlinkAll(sid: string): Promise<void>;
}

export function createModuleRegistry(modules: readonly ProfileModule[]): ModuleRegistry {
  const byId = new Map<ModuleId, ProfileModule>();
  for (const module of modules) {
    if (byId.has(module.id)) throw new Error(`module registered twice: ${module.id}`);
    byId.set(module.id, module);
  }
  const ordered = [...modules].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active'));

  const linked = (sid: string) => ordered.filter(module => module.linked(sid) !== null);

  return {
    list: () => ordered,
    get: id => byId.get(id) ?? null,
    linked,
    tools(sid) {
      return Object.assign({}, ...linked(sid).map(module => module.tools(sid))) as ToolSet;
    },
    async unlinkAll(sid) {
      const failures: unknown[] = [];
      for (const module of linked(sid)) await module.unlink(sid).catch((error: unknown) => failures.push(error));
      if (failures.length > 0) throw new AggregateError(failures, 'a module failed to unlink');
    }
  };
}
