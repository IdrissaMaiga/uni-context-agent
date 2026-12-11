'use client';

import { useState, type FormEvent } from 'react';
import type { Scope } from '@rag/profile';
import { useI18n } from '../lib/i18n/context.tsx';
import { formatTime, problemText } from '../lib/i18n/messages.ts';
import { api } from '../lib/profile/client.ts';
import type { LinkResultView, ModuleView } from '../lib/profile/views.ts';
import { Badge } from './badge.tsx';
import { DatabaseIcon, LinkIcon, RefreshIcon } from './icons.tsx';

// The Neptun link (architecture.md, Sections 8.2 and 8.5): its status, the consent screen for
// linking (what is read, where it goes, what is kept), the Neptun code, the password and, after a
// 202, the one-time code; refresh and unlink. Every scope is granted by default; the choice of
// scopes waits behind a closed "Advanced" disclosure. The modules the design plans beside Neptun
// are not shown to students. The password and the one-time code live in the form until the
// request is sent.

interface Props {
  csrf: string;
  modules: ModuleView[];
  onChanged(): Promise<void> | void;
}

export function ProfileModules({ csrf, modules, onChanged }: Props) {
  const neptun = modules.find(module => module.id === 'neptun');
  return <div className="profile-modules">{neptun && <NeptunModule csrf={csrf} module={neptun} onChanged={onChanged} />}</div>;
}

function LinkBadge({ module }: { module: ModuleView }) {
  const { t } = useI18n();
  const link = module.link;
  if (link?.status === 'active' && link.live) return <Badge tone="success">{t.modules.linked}</Badge>;
  if (link && (link.status === 'expired' || link.status === 'active')) return <Badge tone="warning">{t.modules.linkEnded}</Badge>;
  return <Badge>{t.modules.notLinked}</Badge>;
}

function LinkStatus({ module }: { module: ModuleView }) {
  const { locale, t } = useI18n();
  const link = module.link;
  if (!link) return <p>{t.modules.notLinkedText}</p>;
  if (link.status === 'active' && link.live) {
    const since = formatTime(link.linkedAt, locale);
    // A kept link is made again at every login; any other ends with the session
    return <p>{module.kept?.valid ? t.modules.linkedKept(since) : t.modules.linkedSince(since)}</p>;
  }
  if (link.status === 'expired' || link.status === 'active') return <p>{t.modules.endedText}</p>;
  return <p>{t.modules.unlinkedEarlier}</p>;
}

// The kept credentials of the account (Section 8.2, the kept link): since when, or that Neptun
// refused them and the link has to be made again
function KeptStatus({ module }: { module: ModuleView }) {
  const { locale, t } = useI18n();
  const kept = module.kept;
  // A live kept link says so in its status already
  if (!kept || (kept.valid && module.link?.status === 'active' && module.link.live)) return null;
  if (kept.valid) return <p className="module-kept">{t.modules.keptSince(formatTime(kept.since, locale))}</p>;
  return <p className="module-kept">{t.modules.keptRefused(kept.lastOutcomeAt ? formatTime(kept.lastOutcomeAt, locale) : formatTime(kept.since, locale))}</p>;
}

function NeptunModule({ csrf, module, onChanged }: { csrf: string; module: ModuleView; onChanged(): Promise<void> | void }) {
  const { t } = useI18n();
  const live = module.link?.status === 'active' && module.link.live;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ neptunCode: '', password: '', oneTimeCode: '' });
  const [scopes, setScopes] = useState<Scope[]>([...module.scopes]);
  const [twoFactor, setTwoFactor] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setOpen(false);
    setTwoFactor(false);
    setForm({ neptunCode: '', password: '', oneTimeCode: '' });
  };

  async function link(event: FormEvent) {
    event.preventDefault();
    if (scopes.length === 0) {
      setMessage(t.modules.grantOne);
      return;
    }
    setBusy(true);
    setMessage(null);
    const body = {
      neptunCode: form.neptunCode,
      password: form.password,
      ...(twoFactor && form.oneTimeCode !== '' && { oneTimeCode: form.oneTimeCode }),
      scopes
    };
    const result = await api<LinkResultView>('/api/profile/modules/neptun/link', { method: 'POST', body, csrf });
    setBusy(false);
    if (result.ok && result.status === 202) {
      setTwoFactor(true);
      setMessage(t.modules.otpAsked);
      return;
    }
    if (result.ok && result.body.status === 'linked') {
      close();
      setMessage(t.modules.linkedDone);
      await onChanged();
      return;
    }
    if (result.ok) return;
    setMessage(problemText(result.problem, t));
  }

  async function refresh() {
    setBusy(true);
    const result = await api('/api/profile/modules/neptun/refresh', { method: 'POST', csrf });
    setBusy(false);
    setMessage(result.ok ? t.modules.readAgain : problemText(result.problem, t));
    await onChanged();
  }

  async function unlink() {
    setBusy(true);
    const result = await api('/api/profile/modules/neptun/link', { method: 'DELETE', csrf });
    setBusy(false);
    setMessage(result.ok ? t.modules.unlinked : problemText(result.problem, t));
    await onChanged();
  }

  return (
    <div className="profile-module">
      <div className="module-head">
        <span className="module-icon module-icon-active" aria-hidden="true">
          <DatabaseIcon size={18} />
        </span>
        <LinkBadge module={module} />
      </div>
      <div className="module-status">
        <LinkStatus module={module} />
        <KeptStatus module={module} />
      </div>
      {message && (
        <p className="alert alert-info" role="status">
          {message}
        </p>
      )}
      <div className="profile-actions">
        {live ? (
          <>
            <button type="button" className="button" onClick={refresh} disabled={busy}>
              <RefreshIcon size={16} />
              {t.modules.refresh}
            </button>
            <button type="button" className="button button-quiet" onClick={unlink} disabled={busy}>
              {t.modules.unlink}
            </button>
            {module.kept?.valid && <span className="field-hint">{t.modules.unlinkForgets}</span>}
          </>
        ) : (
          !open && (
            <button type="button" className="button button-primary" onClick={() => setOpen(true)} disabled={busy}>
              <LinkIcon size={16} />
              {t.modules.linkNeptun}
            </button>
          )
        )}
      </div>

      {open && !live && (
        <form className="profile-consent form" onSubmit={link}>
          <h4>{t.modules.beforeLink}</h4>
          <p>{t.modules.consentRead}</p>
          <p>{t.modules.consentKeep}</p>
          <details className="profile-advanced">
            <summary>{t.modules.advanced}</summary>
            <fieldset className="profile-scopes">
              <legend>{t.modules.grant}</legend>
              {module.scopes.map(scope => (
                <label key={scope} className="profile-check">
                  <input
                    type="checkbox"
                    checked={scopes.includes(scope)}
                    onChange={event => setScopes(event.target.checked ? [...scopes, scope] : scopes.filter(granted => granted !== scope))}
                    disabled={busy}
                  />
                  {t.modules.scopes[scope] ?? scope}
                </label>
              ))}
            </fieldset>
          </details>
          <label className="field">
            <span className="field-label">{t.modules.neptunCode}</span>
            <input name="neptunCode" autoComplete="username" maxLength={32} required value={form.neptunCode} onChange={event => setForm({ ...form, neptunCode: event.target.value })} disabled={busy} />
          </label>
          <label className="field">
            <span className="field-label">{t.modules.password}</span>
            <input name="password" type="password" autoComplete="current-password" maxLength={200} required value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} disabled={busy} />
          </label>
          {twoFactor && (
            <label className="field">
              <span className="field-label">{t.modules.oneTimeCode}</span>
              <input name="oneTimeCode" inputMode="numeric" pattern="\d{6}" maxLength={6} required autoComplete="one-time-code" value={form.oneTimeCode} onChange={event => setForm({ ...form, oneTimeCode: event.target.value })} disabled={busy} />
            </label>
          )}
          <div className="profile-actions">
            <button type="submit" className="button button-primary" disabled={busy}>
              {twoFactor ? t.modules.linkWithCode : t.modules.link}
            </button>
            <button type="button" className="button" onClick={close} disabled={busy}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
