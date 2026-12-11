'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { fetchWithSession } from '../lib/auth/client.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import { responseProblemText } from '../lib/i18n/messages.ts';
import { AlertIcon, CheckIcon, LockIcon } from './icons.tsx';

// The password of the signed-in account on the profile page (architecture.md, Section 9): the
// current password, the new one twice under the rule of registration. POST /api/account/password
// sets it and ends every other session of the account; this one stays signed in.

export const MIN_PASSWORD_LENGTH = 12;
const CURRENT_PASSWORD_REFUSED = 'Current password not accepted';

export function ProfilePassword({ csrf }: { csrf: string }) {
  const { t } = useI18n();
  const tp = t.password;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const currentId = useId();
  const nextId = useId();
  const againId = useId();
  const hintId = useId();
  const currentField = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone(null);
    if (next.length < MIN_PASSWORD_LENGTH) {
      setError(tp.tooShort);
      return;
    }
    if (next !== again) {
      setError(tp.differ);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetchWithSession('/api/account/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ currentPassword: current, newPassword: next, confirmPassword: again })
      });
      if (response.ok) {
        const body = (await response.json().catch(() => null)) as { sessionsEnded?: unknown } | null;
        setDone(tp.changed(typeof body?.sessionsEnded === 'number' ? body.sessionsEnded : 0));
        setCurrent('');
        setNext('');
        setAgain('');
        return;
      }
      const title = ((await response.clone().json().catch(() => null)) as { title?: unknown } | null)?.title;
      setError(title === CURRENT_PASSWORD_REFUSED ? tp.wrongCurrent : await responseProblemText(response, t));
      setCurrent('');
      currentField.current?.focus();
    } catch {
      setError(tp.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="profile-password-title">
      <header className="card-header">
        <span className="card-icon" aria-hidden="true">
          <LockIcon />
        </span>
        <div>
          <h2 id="profile-password-title">{tp.title}</h2>
          <p className="card-lead">{tp.lead}</p>
        </div>
      </header>
      <form className="form profile-password-form" onSubmit={submit}>
        {error && (
          <p className="alert alert-error" role="alert">
            <AlertIcon />
            <span>{error}</span>
          </p>
        )}
        {done && (
          <p className="alert alert-success" role="status">
            <CheckIcon />
            <span>{done}</span>
          </p>
        )}
        <div className="field">
          <label className="field-label" htmlFor={currentId}>
            {tp.current}
          </label>
          <input
            id={currentId}
            ref={currentField}
            type="password"
            name="currentPassword"
            autoComplete="current-password"
            required
            maxLength={256}
            value={current}
            onChange={event => setCurrent(event.target.value)}
            disabled={busy}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={nextId}>
            {tp.next}
          </label>
          <input
            id={nextId}
            type="password"
            name="newPassword"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={256}
            aria-describedby={hintId}
            value={next}
            onChange={event => setNext(event.target.value)}
            disabled={busy}
          />
          <p className="field-hint" id={hintId}>
            {tp.nextHint}
          </p>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={againId}>
            {tp.again}
          </label>
          <input
            id={againId}
            type="password"
            name="confirmPassword"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={256}
            value={again}
            onChange={event => setAgain(event.target.value)}
            disabled={busy}
          />
        </div>
        <p className="note">{tp.otherSessions}</p>
        <div className="profile-actions">
          <button type="submit" className="button button-primary" disabled={busy || current === '' || next === '' || again === ''}>
            {tp.submit}
          </button>
        </div>
      </form>
    </section>
  );
}
