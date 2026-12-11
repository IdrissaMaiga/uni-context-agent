'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { browserSessionClient, fetchWithSession, type SessionClient } from '../lib/auth/client.ts';
import { problemMessage } from '../lib/chat/problem-message.ts';
import { useI18n } from '../lib/i18n/context.tsx';

// The forms of the admin page, enhanced in the browser (architecture.md, Sections 3.1 and 9). The
// forms post to the administrator routes and come back with a 303, which works without script and
// stays as it is. With script, the submit is intercepted and the same form body is posted with the
// session-aware fetch, so a post after the access token's fifteen minutes rotates the session and
// is sent again instead of landing on the route's problem detail; the browser then goes where the
// redirect led. The fetch of the browser follows the redirect itself and does not expose its
// Location, so the page the redirect reached is read from the response and loaded. A form with a
// `data-confirm` text asks first. A refused post is answered with its problem detail instead of a
// redirect (the x-admin-inline header), which is shown above the forms, scrolled into view, with
// the values typed into the form kept. A form that carries a file (multipart) is sent as FormData,
// so the upload reaches the route whole.

export interface AdminFormsClient extends SessionClient {
  // Where the browser goes after the post
  navigate(url: string): void;
  // The question of a form that asks before a destructive or heavy action (its data-confirm text)
  confirm?(message: string): boolean;
}

// A form that posts to an administrator route; the filter form (a GET of the page) is left alone
export function isAdminPost(form: HTMLFormElement): boolean {
  const action = form.getAttribute('action') ?? '';
  return form.method === 'post' && new URL(action, window.location.href).pathname.startsWith('/api/admin/');
}

// The body of the form as the browser would send it, with the button that submitted it
export function formBody(form: HTMLFormElement, submitter: HTMLElement | null): URLSearchParams {
  const body = new URLSearchParams();
  for (const [name, value] of new FormData(form)) if (typeof value === 'string') body.append(name, value);
  if ((submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) && submitter.name) body.append(submitter.name, submitter.value);
  return body;
}

// The body of a multipart form with its files and the button that submitted it
export function formData(form: HTMLFormElement, submitter: HTMLElement | null): FormData {
  const data = new FormData(form);
  if ((submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) && submitter.name) data.append(submitter.name, submitter.value);
  return data;
}

export function AdminForms({ children, client }: { children: ReactNode; client?: AdminFormsClient }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const alert = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) alert.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  async function submit(event: FormEvent<HTMLElement>) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !isAdminPost(form)) return;
    event.preventDefault();
    const question = form.dataset.confirm;
    if (question && !(client?.confirm ?? ((message: string) => window.confirm(message)))(question)) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    const session = client ?? { ...browserSessionClient(), navigate: (url: string) => window.location.assign(url) };
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    try {
      const multipart = form.enctype === 'multipart/form-data';
      const init: RequestInit = multipart
        ? { method: 'POST', headers: { 'x-admin-inline': '1' }, body: formData(form, submitter) }
        : { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-admin-inline': '1' }, body: formBody(form, submitter).toString() };
      const response = await fetchWithSession(form.getAttribute('action') ?? '', init, session);
      if (response.redirected) {
        session.navigate(response.url);
        return;
      }
      if (response.ok) {
        // Not expected of a form post, which always redirects; the page is loaded again
        session.navigate(window.location.href);
        return;
      }
      // 401 after the retry: the session has ended and the browser is on its way to the login page
      if (response.status === 401) return;
      setError(await problemMessage(response));
    } catch {
      setError(t.admin.forms.connectionFailed);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div className="admin-forms" onSubmit={submit} aria-busy={pending || undefined}>
      {error && (
        <p className="alert alert-error" role="alert" ref={alert}>
          {error}
        </p>
      )}
      {children}
    </div>
  );
}
