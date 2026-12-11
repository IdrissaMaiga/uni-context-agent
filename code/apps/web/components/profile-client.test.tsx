// @vitest-environment happy-dom
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContextView, ModulesView, SettingsView } from '../lib/profile/views.ts';
import { afterLoad, NOTICE_MS, ProfileClient } from './profile-client.tsx';

// The profile page in a document, with the routes stubbed: no server, no Neptun

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<() => void> = [];

async function mount(element: ReactElement) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
}

afterEach(() => {
  while (mounted.length > 0) mounted.pop()!();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 0))));

type Answer = () => Response;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': status < 400 ? 'application/json' : 'application/problem+json' } });
const unavailable = () => json(503, { type: 'about:blank', title: 'Service unavailable', status: 503, detail: 'The database could not be reached. Please try again later.' });

function stubRoutes(answers: Record<string, Answer[]>) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${new URL(String(input), 'http://localhost').pathname}`;
    calls.push(key);
    const answer = answers[key]?.shift();
    if (!answer) throw new Error(`no answer left for ${key}`);
    return answer();
  });
  return calls;
}

const AT = '2026-10-19T10:00:00.000Z';

const CSE = 'Mérnökinformatikus BSc (nappali, F tanterv)';

const settings: SettingsView = {
  name: 'Kiss Anna',
  programme: { value: CSE, matched: CSE, origin: 'manual', confirmedAt: null },
  specialisation: { value: null, matched: null, origin: 'manual', confirmedAt: null },
  semester: { value: 5, origin: 'manual', confirmedAt: null },
  answerLanguage: 'en',
  personalisation: true,
  version: 1,
  updatedAt: AT
};

const modules: ModulesView = {
  modules: [
    {
      id: 'neptun',
      name: 'Neptun',
      status: 'active',
      linkMethod: 'password',
      scopes: ['programme', 'subjects'],
      link: { status: 'active', scopes: ['programme'], linkedAt: AT, lastRefreshedAt: null, expiresAt: null, live: true },
      kept: null
    }
  ]
};

const context: ContextView = { facts: [] };

const alerts = (container: HTMLElement) => Array.from(container.querySelectorAll('[role=alert]')).map(alert => alert.textContent);

describe('profile client', () => {
  it('clears the error of a part when a later load of that part succeeds', async () => {
    const calls = stubRoutes({
      'GET /api/profile': [() => json(200, settings)],
      'GET /api/profile/modules': [() => json(200, modules), () => json(200, modules)],
      'GET /api/profile/context': [unavailable, () => json(200, context)],
      'POST /api/profile/modules/neptun/refresh': [() => json(200, { facts: [] })]
    });
    const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
    await settle();

    expect(alerts(container)).toEqual(['Service unavailable: The database could not be reached. Please try again later.']);
    expect(container.textContent).toContain('Loading the Neptun data in use.');

    // The refresh of the Neptun module loads the modules and the facts again
    const refresh = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Refresh');
    await act(async () => refresh!.click());
    await settle();

    expect(calls).toEqual(['GET /api/profile', 'GET /api/profile/modules', 'GET /api/profile/context', 'POST /api/profile/modules/neptun/refresh', 'GET /api/profile/modules', 'GET /api/profile/context']);
    expect(alerts(container)).toEqual([]);
    expect(container.textContent).toContain('No Neptun data are in use.');
  });

  it('keeps the error of a part that fails again, beside the others', async () => {
    stubRoutes({
      'GET /api/profile': [unavailable],
      'GET /api/profile/modules': [() => json(200, modules), () => json(200, modules)],
      'GET /api/profile/context': [unavailable, unavailable],
      'POST /api/profile/modules/neptun/refresh': [() => json(200, { facts: [] })]
    });
    const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
    await settle();
    expect(alerts(container)).toHaveLength(2);

    const refresh = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Refresh');
    await act(async () => refresh!.click());
    await settle();
    expect(alerts(container)).toHaveLength(2);
  });

  it('shows the account with the name and the programme and specialisation as plain text fields without suggestions', async () => {
    stubRoutes({
      'GET /api/profile': [() => json(200, settings)],
      'GET /api/profile/modules': [() => json(200, modules)],
      'GET /api/profile/context': [() => json(200, context)]
    });
    const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
    await settle();
    expect(container.querySelector<HTMLInputElement>('input[name=name]')!.value).toBe('Kiss Anna');
    expect(container.textContent).toContain('anna@example.com');
    expect(container.querySelector('select')).toBeNull();
    const programme = container.querySelector<HTMLInputElement>('input[name=programme]')!;
    expect(programme.value).toBe(CSE);
    expect(programme.hasAttribute('list')).toBe(false);
    const specialisation = container.querySelector<HTMLInputElement>('input[name=specialisation]')!;
    expect(specialisation.value).toBe('');
    expect(container.querySelector('datalist')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('input[name=semester]')!.type).toBe('number');
    expect(container.querySelectorAll('input[type=radio]')).toHaveLength(2);
    expect(container.textContent).toContain(`Matched to ${CSE}`);
  });

  it('says when the typed programme matches no known one', async () => {
    const unmatched = { ...settings, programme: { value: 'Gépészmérnök BSc', matched: null, origin: 'manual' as const, confirmedAt: null } };
    stubRoutes({
      'GET /api/profile': [() => json(200, unmatched)],
      'GET /api/profile/modules': [() => json(200, modules)],
      'GET /api/profile/context': [() => json(200, context)]
    });
    const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
    await settle();
    expect(container.querySelector<HTMLInputElement>('input[name=programme]')!.value).toBe('Gépészmérnök BSc');
    expect(container.querySelector('.hint-warning')?.textContent).toContain('answers are not narrowed to one programme');
  });

  it('sends a name edit with the version of the settings', async () => {
    const sent: Array<{ body: unknown; ifMatch: string | null }> = [];
    const calls = stubRoutes({
      'GET /api/profile': [() => json(200, settings)],
      'GET /api/profile/modules': [() => json(200, modules)],
      'GET /api/profile/context': [() => json(200, context)],
      'PATCH /api/profile': [() => json(200, { ...settings, name: 'Kiss Anna Mária', version: 2 })]
    });
    const stubbed = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PATCH') sent.push({ body: JSON.parse(String(init.body)) as unknown, ifMatch: new Headers(init.headers).get('if-match') });
      return stubbed(input, init);
    });
    const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
    await settle();
    const input = container.querySelector<HTMLInputElement>('input[name=name]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, 'Kiss Anna Mária');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Save name')!;
    await act(async () => save.click());
    await settle();
    expect(calls).toContain('PATCH /api/profile');
    expect(sent).toEqual([{ body: { name: 'Kiss Anna Mária' }, ifMatch: '"1"' }]);
    expect(container.textContent).toContain('Name saved.');
  });

  it('keeps the error of a refused save as an alert after the notice time, until the next save succeeds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      stubRoutes({
        'GET /api/profile': [() => json(200, settings)],
        'GET /api/profile/modules': [() => json(200, modules)],
        'GET /api/profile/context': [() => json(200, context)],
        'PATCH /api/profile': [unavailable, () => json(200, { ...settings, name: 'Kiss Anna Mária', version: 2 })]
      });
      const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
      const input = container.querySelector<HTMLInputElement>('input[name=name]')!;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        setValue.call(input, 'Kiss Anna Mária');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const save = () => Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Save name')!;
      await act(async () => save().click());
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
      expect(alerts(container)).toEqual(['Service unavailable: The database could not be reached. Please try again later.']);
      expect(container.querySelector('.alert-error')).not.toBeNull();
      // Long after the time a notice stays, the error is still there
      await act(async () => void (await vi.advanceTimersByTimeAsync(NOTICE_MS * 3)));
      expect(alerts(container)).toHaveLength(1);
      await act(async () => save().click());
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
      expect(alerts(container)).toEqual([]);
      expect(container.querySelector('[role=status]')?.textContent).toBe('Name saved.');
      await act(async () => void (await vi.advanceTimersByTimeAsync(NOTICE_MS + 1)));
      expect(container.querySelector('[role=status]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers only the values Neptun gives, and says why the button waits without a link', async () => {
    const sent: unknown[] = [];
    stubRoutes({
      'GET /api/profile': [() => json(200, settings)],
      'GET /api/profile/modules': [() => json(200, modules)],
      'GET /api/profile/context': [() => json(200, context)],
      'GET /api/profile/neptun-values': [() => json(200, { programme: CSE, specialisation: null, semester: 5, currentTerm: '2026/27/1' })],
      'POST /api/profile/neptun-values': [() => json(200, { ...settings, version: 2 })]
    });
    const stubbed = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') sent.push(JSON.parse(String(init.body)) as unknown);
      return stubbed(input, init);
    });
    const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
    await settle();
    const fill = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Fill from Neptun')!;
    await act(async () => fill.click());
    await settle();
    const boxes = Array.from(container.querySelectorAll<HTMLInputElement>('.profile-offered input[type=checkbox]'));
    expect(boxes.map(box => [box.checked, box.disabled])).toEqual([
      [true, false],
      [false, true],
      [true, false]
    ]);
    expect(container.querySelector('.profile-offered')?.textContent).toContain('Specialisation: not given by Neptun');
    const apply = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Apply the ticked values')!;
    await act(async () => apply.click());
    await settle();
    expect(sent).toEqual([{ fields: ['programme', 'semester'] }]);
    expect(container.textContent).toContain('Values from Neptun applied.');
  });

  it('shows the reason beside a disabled Fill from Neptun, and plain words for the data in use', async () => {
    const unlinked: ModulesView = { modules: [{ ...modules.modules[0]!, link: null }] };
    stubRoutes({
      'GET /api/profile': [() => json(200, settings)],
      'GET /api/profile/modules': [() => json(200, unlinked)],
      'GET /api/profile/context': [() => json(200, { facts: [{ key: 'currentTerm', value: '2026/27/1', source: 'neptun', fetchedAt: AT, staleAt: AT, fresh: true }] })]
    });
    const container = await mount(<ProfileClient csrf="token" email="anna@example.com" />);
    await settle();
    const fill = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Fill from Neptun')!;
    expect(fill.disabled).toBe(true);
    expect(container.querySelector(`#${fill.getAttribute('aria-describedby')}`)?.textContent).toBe('Link Neptun below first');
    expect(container.textContent).toContain('In use for your questions in this session: your current term.');
    expect(container.querySelector('table')).toBeNull();
    // The scopes wait behind a closed disclosure once the link form is open
    const open = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Link Neptun')!;
    await act(async () => open.click());
    expect(container.querySelector('details.profile-advanced')?.hasAttribute('open')).toBe(false);
  });

  it('sets and clears the error of one part without touching the others', () => {
    const problem = { status: 503, title: 'Service unavailable', detail: 'Later.' };
    const failed = afterLoad({}, 'facts', problem);
    expect(failed).toEqual({ facts: 'Service unavailable: Later.' });
    expect(afterLoad(failed, 'modules', null)).toBe(failed);
    expect(afterLoad(failed, 'modules', problem)).toEqual({ facts: 'Service unavailable: Later.', modules: 'Service unavailable: Later.' });
    expect(afterLoad(failed, 'facts', null)).toEqual({});
  });
});
