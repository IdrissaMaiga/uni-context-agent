'use client';

import { useState, type FormEvent } from 'react';
import { useI18n } from '../lib/i18n/context.tsx';
import { api, type ProblemDetail } from '../lib/profile/client.ts';
import type { SettingsView } from '../lib/profile/views.ts';
import { Badge } from './badge.tsx';

// The account card of the profile page (architecture.md, Sections 4.2 and 8.5): the full name,
// editable, the e-mail address and the role. The name is sent with the version of the settings in
// If-Match, so an edit made elsewhere in the meantime is refused with 412 like a settings edit.

interface Props {
  csrf: string;
  email: string;
  settings: SettingsView;
  etag: string;
  onSaved(view: SettingsView, etag: string, message: string): void;
  onFailed(problem: ProblemDetail): Promise<void> | void;
}

export function ProfileAccount({ csrf, email, settings, etag, onSaved, onFailed }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState(settings.name ?? '');
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === (settings.name ?? '')) {
      onSaved(settings, etag, t.profile.nothingChanged);
      return;
    }
    setBusy(true);
    const result = await api<SettingsView>('/api/profile', { method: 'PATCH', body: { name: trimmed }, csrf, ifMatch: etag });
    setBusy(false);
    if (result.ok) onSaved(result.body, result.etag ?? `"${result.body.version}"`, t.profile.nameSaved);
    else await onFailed(result.problem);
  }

  return (
    <form className="form profile-account" onSubmit={save}>
      <dl className="account-facts">
        <div>
          <dt>{t.profile.email}</dt>
          <dd>{email}</dd>
        </div>
        <div>
          <dt>{t.profile.role}</dt>
          <dd>
            <Badge tone="info">{t.nav.roles.student}</Badge>
          </dd>
        </div>
      </dl>
      <div className="inline-field">
        <label className="field">
          <span className="field-label">{t.profile.fullName}</span>
          <input name="name" autoComplete="name" maxLength={200} required value={name} onChange={event => setName(event.target.value)} disabled={busy} />
        </label>
        <button type="submit" className="button" disabled={busy}>
          {t.profile.saveName}
        </button>
      </div>
    </form>
  );
}
