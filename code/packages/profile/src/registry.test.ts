import { describe, expect, it } from 'vitest';
import { createLinkStore, createNeptunSimulator, SIMULATOR_ACCOUNTS, SIMULATOR_PASSWORD } from '@rag/neptun';
import { createNeptunModule } from './neptun-module.ts';
import { plannedModules } from './planned.ts';
import { createModuleRegistry } from './registry.ts';

// The module registry with the Neptun module and the four planned modules

const WEDNESDAY = new Date('2026-10-14T08:00:00Z');
const SESSION_END = new Date(WEDNESDAY.getTime() + 12 * 60 * 60_000);

function registry() {
  const now = () => WEDNESDAY;
  const port = createNeptunSimulator({ now });
  const links = createLinkStore({ now });
  const neptun = createNeptunModule({ port, links, now });
  return { registry: createModuleRegistry([...plannedModules(), neptun]), neptun, links };
}

describe('module registry', () => {
  it('lists the active module first, then the planned ones, each with its status, link method and scopes', () => {
    const { registry: modules } = registry();
    expect(modules.list().map(module => [module.id, module.status, module.linkMethod])).toEqual([
      ['neptun', 'active', 'password'],
      ['email', 'planned', 'oauth'],
      ['calendar', 'planned', 'oauth'],
      ['lms', 'planned', 'oauth'],
      ['custom', 'planned', 'key']
    ]);
    expect(modules.get('email')?.name).toBe('E-mail account');
    expect(modules.get('lms')?.name).toBe('Learning management system');
    expect(modules.get('custom')?.scopes).toEqual([]);
  });

  it('refuses a module registered twice', () => {
    expect(() => createModuleRegistry([...plannedModules(), ...plannedModules()])).toThrow(/registered twice/);
  });

  it('gives a planned module no behaviour: linking is unavailable, nothing is linked, no tool, no fact', async () => {
    const { registry: modules } = registry();
    const email = modules.get('email')!;
    expect(await email.link({ sid: 'sid-1', credentials: { method: 'oauth', code: 'c' }, sessionExpiresAt: SESSION_END })).toEqual({ status: 'unavailable' });
    expect(email.linked('sid-1')).toBeNull();
    expect(email.tools('sid-1')).toEqual({});
    expect(await email.refresh('sid-1', ['mail'])).toEqual([]);
    expect(await email.settings('sid-1')).toBeNull();
    await email.unlink('sid-1');
  });

  it('knows the linked modules of a session, gathers their tools and unlinks them all at logout', async () => {
    const { registry: modules, neptun, links } = registry();
    expect(modules.linked('sid-1')).toEqual([]);
    expect(modules.tools('sid-1')).toEqual({});

    await neptun.link({ sid: 'sid-1', credentials: { method: 'password', username: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD }, scopes: ['grades', 'exams'], sessionExpiresAt: SESSION_END });
    expect(modules.linked('sid-1').map(module => module.id)).toEqual(['neptun']);
    expect(Object.keys(modules.tools('sid-1')).sort()).toEqual(['get_exams', 'get_grades']);
    expect(modules.linked('sid-2')).toEqual([]);

    await modules.unlinkAll('sid-1');
    expect(modules.linked('sid-1')).toEqual([]);
    expect(links.size()).toBe(0);
  });

  it('unlinks every module at logout even when one fails, and reports the failure afterwards', async () => {
    const { neptun } = registry();
    const calls: string[] = [];
    const failing = { ...plannedModules()[0]!, linked: () => ({ scopes: [], expiresAt: SESSION_END }), unlink: async () => void calls.push('email') };
    const broken = { ...failing, id: 'custom' as const, unlink: async () => {
      calls.push('custom');
      throw new Error('remote logout failed');
    } };
    const modules = createModuleRegistry([neptun, broken, failing]);
    await expect(modules.unlinkAll('sid-1')).rejects.toBeInstanceOf(AggregateError);
    expect(calls.sort()).toEqual(['custom', 'email']);
  });
});
