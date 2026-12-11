// @vitest-environment happy-dom
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { AdminForms, formBody, isAdminPost, type AdminFormsClient } from './admin-forms.tsx';

// The enhanced admin forms in a document, with an injected client: no server, no navigation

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
});

const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 0))));

type Answer = () => Response;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': status < 400 ? 'application/json' : 'application/problem+json' } });
const sessionProblem = () => json(401, { type: 'about:blank', title: 'Unauthorised', status: 401, detail: 'A valid session is required.' });

// The response the browser's fetch hands back after following the 303 of the route: the admin page
function redirectedTo(url: string): Response {
  const response = new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } });
  Object.defineProperties(response, { redirected: { value: true }, url: { value: url } });
  return response;
}

function harness(answers: Record<string, Answer[]>) {
  const calls: Array<{ path: string; init: RequestInit | undefined }> = [];
  const navigations: string[] = [];
  let logins = 0;
  const client: AdminFormsClient = {
    fetch: async (input, init) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      calls.push({ path, init });
      const answer = answers[path]?.shift();
      if (!answer) throw new Error(`no answer left for ${path}`);
      return answer();
    },
    csrf: () => 'csrf-of-this-browser',
    toLogin: () => {
      logins += 1;
    },
    navigate: url => {
      navigations.push(url);
    }
  };
  return { client, calls, navigations, logins: () => logins, paths: () => calls.map(call => call.path) };
}

const REINDEX = '/api/admin/documents/1f1a4d58-0000-4000-8000-000000000001/reindex';
const PAGE = 'http://localhost:3000/admin?status=active&notice=reindex_queued';

const reindexForm = (
  <form method="post" action={REINDEX} className="inline">
    <input type="hidden" name="csrf" value="token-of-the-page" />
    <input type="hidden" name="next" value="/admin?status=active" />
    <button type="submit">Re-index</button>
  </form>
);

const clickSubmit = (container: HTMLElement) => act(async () => container.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
const alertText = (container: HTMLElement) => container.querySelector('[role=alert]')?.textContent ?? null;

describe('admin forms', () => {
  it('posts the form as the browser would and goes where the redirect led', async () => {
    const { client, calls, navigations } = harness({ [REINDEX]: [() => redirectedTo(PAGE)] });
    const container = await mount(<AdminForms client={client}>{reindexForm}</AdminForms>);

    await clickSubmit(container);
    await settle();

    expect(calls).toHaveLength(1);
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(calls[0]!.init?.body).toBe('csrf=token-of-the-page&next=%2Fadmin%3Fstatus%3Dactive');
    expect(navigations).toEqual([PAGE]);
    expect(alertText(container)).toBeNull();
  });

  it('rotates the session once and posts again after the access token has expired', async () => {
    const { client, calls, paths, navigations, logins } = harness({
      [REINDEX]: [sessionProblem, () => redirectedTo(PAGE)],
      '/api/auth/refresh': [() => json(200, { expiresAt: '2026-10-19T22:00:00.000Z' })]
    });
    const container = await mount(<AdminForms client={client}>{reindexForm}</AdminForms>);

    await clickSubmit(container);
    await settle();

    expect(paths()).toEqual([REINDEX, '/api/auth/refresh', REINDEX]);
    expect(new Headers(calls[1]!.init?.headers).get('x-csrf-token')).toBe('csrf-of-this-browser');
    expect(calls[2]!.init?.body).toBe(calls[0]!.init?.body);
    expect(navigations).toEqual([PAGE]);
    expect(logins()).toBe(0);
  });

  it('shows the problem detail of a refused post and stays on the page', async () => {
    const { client, navigations } = harness({ [REINDEX]: [() => json(403, { type: 'about:blank', title: 'Forbidden', status: 403, detail: 'The CSRF check failed. Reload the page and try again.' })] });
    const container = await mount(<AdminForms client={client}>{reindexForm}</AdminForms>);

    await clickSubmit(container);
    await settle();

    expect(alertText(container)).toBe('Forbidden: The CSRF check failed. Reload the page and try again.');
    expect(navigations).toEqual([]);
    expect(container.querySelector('.admin-forms')?.getAttribute('aria-busy')).toBeNull();
  });

  it('reports a connection failure', async () => {
    const { client, navigations } = harness({});
    const container = await mount(<AdminForms client={client}>{reindexForm}</AdminForms>);
    await clickSubmit(container);
    await settle();
    expect(alertText(container)).toBe('The connection to the server failed. Please try again.');
    expect(navigations).toEqual([]);
  });

  it('leaves the browser on its way to the login page when the session has ended', async () => {
    const { client, paths, navigations, logins } = harness({
      [REINDEX]: [sessionProblem],
      '/api/auth/refresh': [() => json(401, { type: 'about:blank', title: 'Unauthorised', status: 401, detail: 'The session has ended.' })]
    });
    const container = await mount(<AdminForms client={client}>{reindexForm}</AdminForms>);

    await clickSubmit(container);
    await settle();

    expect(paths()).toEqual([REINDEX, '/api/auth/refresh']);
    expect(logins()).toBe(1);
    expect(navigations).toEqual([]);
    expect(alertText(container)).toBeNull();
  });

  it('intercepts only the posts to the administrator routes', async () => {
    const { client, calls } = harness({});
    const container = await mount(
      <AdminForms client={client}>
        <form method="get" action="/admin" className="admin-filter">
          <select name="status" defaultValue="active">
            <option value="active">active</option>
          </select>
          <button type="submit">Filter</button>
        </form>
        <form method="post" action="/api/auth/logout" className="inline">
          <button type="submit">Log out</button>
        </form>
      </AdminForms>
    );
    const [filter, logout] = Array.from(container.querySelectorAll('form'));
    expect(isAdminPost(filter!)).toBe(false);
    expect(isAdminPost(logout!)).toBe(false);

    // A submit the component leaves alone keeps its default: the browser sends the form itself
    let kept = false;
    await act(async () => {
      kept = filter!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(kept).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('builds the body from the fields and the button that submitted the form', () => {
    const form = document.createElement('form');
    form.innerHTML =
      '<input type="hidden" name="csrf" value="t"><input type="hidden" name="next" value="/admin"><input type="checkbox" name="sourceIds" value="a" checked><input type="checkbox" name="sourceIds" value="b" checked><button type="submit" name="stage" value="index">Index</button>';
    const button = form.querySelector('button')!;
    expect(formBody(form, button).toString()).toBe('csrf=t&next=%2Fadmin&sourceIds=a&sourceIds=b&stage=index');
    expect(formBody(form, null).toString()).toBe('csrf=t&next=%2Fadmin&sourceIds=a&sourceIds=b');
  });

  it('asks before a form with a confirmation text and posts only when the administrator agrees', async () => {
    const asked: string[] = [];
    let answer = false;
    const { client, calls, navigations } = harness({ [REINDEX]: [() => redirectedTo(PAGE)] });
    const confirming: AdminFormsClient = {
      ...client,
      confirm: message => {
        asked.push(message);
        return answer;
      }
    };
    const container = await mount(
      <AdminForms client={confirming}>
        <form method="post" action={REINDEX} className="inline" data-confirm="Re-index this document?">
          <input type="hidden" name="csrf" value="token-of-the-page" />
          <button type="submit">Re-index</button>
        </form>
      </AdminForms>
    );
    await clickSubmit(container);
    await settle();
    expect(asked).toEqual(['Re-index this document?']);
    expect(calls).toHaveLength(0);

    answer = true;
    await clickSubmit(container);
    await settle();
    expect(calls).toHaveLength(1);
    expect(new Headers(calls[0]!.init?.headers).get('x-admin-inline')).toBe('1');
    expect(navigations).toEqual([PAGE]);
  });

  it('sends a form that carries a file as multipart form data, without a content type of its own', async () => {
    const UPLOAD = '/api/admin/documents/1f1a4d58-0000-4000-8000-000000000001/versions';
    const { client, calls, navigations } = harness({ [UPLOAD]: [() => redirectedTo(PAGE)] });
    const container = await mount(
      <AdminForms client={client}>
        <form method="post" action={UPLOAD} encType="multipart/form-data">
          <input type="hidden" name="csrf" value="token-of-the-page" />
          <input type="file" name="file" />
          <button type="submit">Upload</button>
        </form>
      </AdminForms>
    );
    await clickSubmit(container);
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init?.body).toBeInstanceOf(FormData);
    expect((calls[0]!.init?.body as FormData).get('csrf')).toBe('token-of-the-page');
    expect(new Headers(calls[0]!.init?.headers).has('content-type')).toBe(false);
    expect(navigations).toEqual([PAGE]);
  });
});
