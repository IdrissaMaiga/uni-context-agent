'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { fetchWithSession } from '../lib/auth/client.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import { responseProblemText } from '../lib/i18n/messages.ts';
import { AlertIcon, TrashIcon } from './icons.tsx';

// The deletion of the student's own account (architecture.md, Section 4.4): what goes is stated,
// the password confirms it, and DELETE /api/account removes the user with everything under it and
// ends every session of the account as logout does. The browser then goes to the login page, which
// says that the account was deleted.

export const DELETED_PATH = '/login?deleted=1';

export function ProfileDeletion({ csrf, navigate = path => window.location.assign(path) }: { csrf: string; navigate?: (path: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordId = useId();
  const field = useRef<HTMLInputElement>(null);

  async function remove(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetchWithSession('/api/account', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ password })
      });
      if (response.ok) {
        navigate(DELETED_PATH);
        return;
      }
      const title = ((await response.clone().json().catch(() => null)) as { title?: unknown } | null)?.title;
      setError(title === 'Password not accepted' ? t.deletion.wrongPassword : await responseProblemText(response, t));
      setPassword('');
      field.current?.focus();
    } catch {
      setError(t.deletion.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card card-danger" aria-labelledby="profile-delete-title">
      <header className="card-header">
        <span className="card-icon card-icon-danger" aria-hidden="true">
          <TrashIcon />
        </span>
        <div>
          <h2 id="profile-delete-title">{t.deletion.title}</h2>
          <p className="card-lead">{t.deletion.lead}</p>
        </div>
      </header>
      <p className="note">{t.deletion.what}</p>
      {!open ? (
        <div className="profile-actions">
          <button
            type="button"
            className="button button-danger"
            onClick={() => {
              setOpen(true);
              requestAnimationFrame(() => field.current?.focus());
            }}
          >
            {t.deletion.open}
          </button>
        </div>
      ) : (
        <form className="form profile-delete-form" onSubmit={remove}>
          {error && (
            <p className="alert alert-error" role="alert">
              <AlertIcon />
              <span>{error}</span>
            </p>
          )}
          <div className="field">
            <label className="field-label" htmlFor={passwordId}>
              {t.deletion.password}
            </label>
            <input
              id={passwordId}
              ref={field}
              type="password"
              name="password"
              autoComplete="current-password"
              required
              maxLength={256}
              value={password}
              onChange={event => setPassword(event.target.value)}
              disabled={busy}
            />
          </div>
          <div className="profile-actions">
            <button type="submit" className="button button-danger" disabled={busy || password === ''}>
              {t.deletion.confirm}
            </button>
            <button
              type="button"
              className="button"
              onClick={() => {
                setOpen(false);
                setPassword('');
                setError(null);
              }}
              disabled={busy}
            >
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
