import type { LinkMethod, ModuleId, ProfileModule, Scope } from './module.ts';

// The planned modules of architecture.md, Section 8.5: an e-mail account, a calendar, the learning
// management system and custom tools, such as an MCP server of the student's choice. They are a
// frame and not a promise: each needs its own design of consent, token storage and data protection
// before it is switched on (Section 14), so they have no behaviour and the profile page lists them
// as not yet available.

export interface PlannedModuleDefinition {
  id: ModuleId;
  name: string;
  linkMethod: LinkMethod;
  scopes: readonly Scope[];
}

export function plannedModule(definition: PlannedModuleDefinition): ProfileModule {
  return {
    ...definition,
    status: 'planned',
    facts: {},
    link: async () => ({ status: 'unavailable' }),
    linked: () => null,
    linkedFor: () => false,
    refresh: async () => [],
    unlink: async () => undefined,
    tools: () => ({}),
    settings: async () => null
  };
}

export function plannedModules(): ProfileModule[] {
  return [
    plannedModule({ id: 'email', name: 'E-mail account', linkMethod: 'oauth', scopes: ['mail'] }),
    plannedModule({ id: 'calendar', name: 'Calendar', linkMethod: 'oauth', scopes: ['calendar'] }),
    plannedModule({ id: 'lms', name: 'Learning management system', linkMethod: 'oauth', scopes: ['subjects', 'messages'] }),
    plannedModule({ id: 'custom', name: 'Custom tools', linkMethod: 'key', scopes: [] })
  ];
}
