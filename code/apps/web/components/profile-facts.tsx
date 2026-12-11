'use client';

import { useState } from 'react';
import { useI18n } from '../lib/i18n/context.tsx';
import { problemText } from '../lib/i18n/messages.ts';
import { api } from '../lib/profile/client.ts';
import type { FactView } from '../lib/profile/views.ts';

// The Neptun data in use (architecture.md, Section 8.5): in plain words, what of the student's
// Neptun record the session holds for the questions (the current term, the registered subjects and
// so on), and the one action that forgets it. The values themselves, their source and their times
// stay on the server; the answers show what they use.

interface Props {
  csrf: string;
  facts: FactView[];
  onChanged(): Promise<void> | void;
}

export function ProfileFacts({ csrf, facts, onChanged }: Props) {
  const { t } = useI18n();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function forget() {
    setBusy(true);
    const result = await api('/api/profile/context', { method: 'DELETE', csrf });
    setBusy(false);
    setMessage(result.ok ? t.facts.forgotten : problemText(result.problem, t));
    await onChanged();
  }

  const inUse = facts.map(fact => t.facts.labels[fact.key] ?? fact.key);

  return (
    <div className="profile-facts">
      {message && (
        <p className="alert alert-info" role="status">
          {message}
        </p>
      )}
      {inUse.length === 0 ? (
        <p className="empty-line">{t.facts.none}</p>
      ) : (
        <>
          <p>{t.facts.inUse(inUse.join(', '))}</p>
          <p className="note">{t.facts.held}</p>
          <div className="profile-actions">
            <button type="button" className="button button-danger" onClick={forget} disabled={busy}>
              {t.facts.forget}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
