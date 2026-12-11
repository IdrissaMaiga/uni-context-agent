import type { ToolSet } from 'ai';
import type { Fact, FactKey } from './facts.ts';

// The module interface of architecture.md, Section 8.5: every linkable source of the student's
// profile implements it, so that the Neptun module and the planned modules (e-mail, calendar,
// learning management system, custom tools) look alike to the registry, the routes and the page.
// A module keeps no credential beyond the link it holds in process memory; the settings a module
// offers persist only after the student confirms them (Section 4.4).

export const MODULE_IDS = ['neptun', 'email', 'calendar', 'lms', 'custom'] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export type ModuleStatus = 'active' | 'planned';

// The way a module is linked: a password with an optional one-time code, OAuth, or a key
export type LinkMethod = 'password' | 'oauth' | 'key';

export const SCOPES = ['programme', 'subjects', 'timetable', 'exams', 'grades', 'messages', 'mail', 'calendar'] as const;
export type Scope = (typeof SCOPES)[number];

export function isScope(value: unknown): value is Scope {
  return typeof value === 'string' && (SCOPES as readonly string[]).includes(value);
}

export type LinkCredentials =
  | { method: 'password'; username: string; password: string; oneTimeCode?: string | undefined }
  | { method: 'oauth'; code: string }
  | { method: 'key'; key: string };

export interface LinkRequest {
  // The assistant session the link belongs to (the `sid` claim, Section 8.2)
  sid: string;
  credentials: LinkCredentials;
  // The scopes the student grants; every scope of the module when omitted
  scopes?: readonly Scope[] | undefined;
  // The end of the assistant session: the hard cap of the link
  sessionExpiresAt: Date;
  // The account of the session, so that the module can tell whether any session of the account
  // still holds a live link (the ModuleLink row of Section 4.2 is kept per account)
  userId?: string | undefined;
}

export type ModuleLinkOutcome =
  | { status: 'linked'; scopes: readonly Scope[]; expiresAt: Date }
  // The module asks for the one-time code: post the credentials again with it
  | { status: 'two_factor_required' }
  // The module demands a captcha: linking stops
  | { status: 'captcha_required' }
  | { status: 'refused' }
  // A planned module, or an active module without a backend in this configuration
  | { status: 'unavailable' };

// What is known about a live link of a session: no secret
export interface LinkState {
  scopes: readonly Scope[];
  expiresAt: Date;
}

// The values a module offers for the settings of Section 8.5, applied only when the student confirms
export interface OfferedSettings {
  programme: string | null;
  specialisation: string | null;
  semester: number | null;
  currentTerm: string | null;
}

// The session's profile context as a module's tools and refresh see it (Section 8.5): the stored
// result sets of the module's calls and the facts. The module decides what it keeps and for how
// long; the context keeps it for the session and drops it with the link.
export interface ModuleFactAccess {
  // The stored rows of a call while they are fresh; null when missing or stale
  result(key: string): readonly unknown[] | null;
  // Keeps the minimised rows of a call for its time to live
  record(key: string, rows: readonly unknown[], ttlMs: number, fetchedAt: Date): void;
  // Adds or replaces facts that a call has read again
  update(facts: readonly Fact[]): void;
}

// One completed tool call, for the trace: no value, no session id
export interface ToolCallTrace {
  module: ModuleId;
  tool: string;
  // 'facts' when the session's stored result answered the call, 'port' when the module's backend did
  source: 'facts' | 'port';
  rows: number;
}

export interface ModuleToolOptions {
  // The session's profile context; without it every call goes to the backend
  facts?: ModuleFactAccess | undefined;
  onCall?: ((call: ToolCallTrace) => void) | undefined;
}

export interface ProfileModule {
  readonly id: ModuleId;
  readonly name: string;
  readonly status: ModuleStatus;
  readonly linkMethod: LinkMethod;
  // The scopes the module can provide
  readonly scopes: readonly Scope[];
  // The facts each scope fills, for the refresh of a stale fact
  readonly facts: Readonly<Partial<Record<Scope, readonly FactKey[]>>>;
  link(request: LinkRequest): Promise<ModuleLinkOutcome>;
  // The live link of the session, or null when there is none or it has ended
  linked(sid: string): LinkState | null;
  // True while any session of the account holds a live link of the module in this process
  linkedFor(userId: string): boolean;
  // Typed facts for the granted scopes, read through the module's backend; the result sets of the
  // calls it made are kept in the given context, so that the tools can answer from them
  refresh(sid: string, scopes: readonly Scope[], facts?: ModuleFactAccess): Promise<Fact[]>;
  unlink(sid: string): Promise<void>;
  // The tool definitions the module adds to the agent for the session's granted scopes
  tools(sid: string, options?: ModuleToolOptions): ToolSet;
  // The values the module offers for the settings; null when it is not linked
  settings(sid: string): Promise<OfferedSettings | null>;
}

// The scopes of a request that the module can provide, in the module's order; every scope of the
// module when the request names none
export function grantedScopes(module: Pick<ProfileModule, 'scopes'>, requested: readonly Scope[] | undefined): Scope[] {
  return requested ? module.scopes.filter(scope => requested.includes(scope)) : [...module.scopes];
}
