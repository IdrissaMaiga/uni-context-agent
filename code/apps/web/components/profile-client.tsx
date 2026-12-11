'use client';

import { useCallback, useEffect, useState } from 'react';

// How long a notice such as "Settings saved." stays
export const NOTICE_MS = 5000;
import { useI18n } from '../lib/i18n/context.tsx';
import { messages, problemText, type Messages } from '../lib/i18n/messages.ts';
import { api, type ProblemDetail } from '../lib/profile/client.ts';
import type { ContextView, ModulesView, SettingsView } from '../lib/profile/views.ts';
import { DatabaseIcon, SettingsIcon, UserIcon } from './icons.tsx';
import { ProfileAccount } from './profile-account.tsx';
import { ProfileDeletion } from './profile-deletion.tsx';
import { ProfileFacts } from './profile-facts.tsx';
import { ProfileModules } from './profile-modules.tsx';
import { ProfilePassword } from './profile-password.tsx';
import { ProfileSettings } from './profile-settings.tsx';

// The profile page of a student (architecture.md, Sections 3.1 and 8.5): the account with the name,
// the settings, and Neptun with the Neptun data in use, in two columns on a wide screen (account and
// settings on the left, Neptun on the right) and one on a narrow one. Each part reads its route on
// load and after a change; the CSRF token of the page goes with every mutation. The name and the
// settings share one version, so both forms send the same ETag. A load that fails shows its problem
// until the same part loads again and succeeds, which clears it. A saved notice goes away after a
// few seconds, or at the next edit on the page; the error of a save stays, as an alert, until the
// next save succeeds or fails.

export type Part = 'settings' | 'modules' | 'facts';
export type LoadErrors = Partial<Record<Part, string>>;

// The load errors after a part has loaded: its own error set on a failure or cleared on a success,
// the errors of the other parts kept
export function afterLoad(errors: LoadErrors, part: Part, problem: ProblemDetail | null, t: Messages = messages('en')): LoadErrors {
  const { [part]: previous, ...rest } = errors;
  if (problem) return { ...rest, [part]: problemText(problem, t) };
  return previous === undefined ? errors : rest;
}

interface Props {
  csrf: string;
  email: string;
}

export function ProfileClient({ csrf, email }: Props) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<{ view: SettingsView; etag: string } | null>(null);
  const [modules, setModules] = useState<ModulesView['modules'] | null>(null);
  const [facts, setFacts] = useState<ContextView['facts'] | null>(null);
  // The load error of each part, cleared when that part loads again
  const [errors, setErrors] = useState<LoadErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  // The refusal of the last save, kept until the next save answers
  const [actionError, setActionError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const result = await api<SettingsView>('/api/profile');
    if (result.ok) setSettings({ view: result.body, etag: result.etag ?? `"${result.body.version}"` });
    setErrors(current => afterLoad(current, 'settings', result.ok ? null : result.problem, t));
  }, [t]);
  const loadModules = useCallback(async () => {
    const result = await api<ModulesView>('/api/profile/modules');
    if (result.ok) setModules(result.body.modules);
    setErrors(current => afterLoad(current, 'modules', result.ok ? null : result.problem, t));
  }, [t]);
  const loadFacts = useCallback(async () => {
    const result = await api<ContextView>('/api/profile/context');
    if (result.ok) setFacts(result.body.facts);
    setErrors(current => afterLoad(current, 'facts', result.ok ? null : result.problem, t));
  }, [t]);

  useEffect(() => {
    void Promise.all([loadSettings(), loadModules(), loadFacts()]);
  }, [loadSettings, loadModules, loadFacts]);

  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const neptunLinked = modules?.some(module => module.id === 'neptun' && module.link?.status === 'active' && module.link.live) ?? false;

  const saved = (view: SettingsView, etag: string, message: string) => {
    setSettings({ view, etag });
    setActionError(null);
    setNotice(message);
  };
  const failed = async (problem: ProblemDetail) => {
    setNotice(null);
    setActionError(problemText(problem, t));
    // The settings moved on under the page: show the current ones
    if (problem.status === 412) await loadSettings();
  };

  return (
    <div className="profile-parts">
      {Object.entries(errors).map(([part, message]) => (
        <p key={part} className="alert alert-error" role="alert">
          {message}
        </p>
      ))}
      {actionError && (
        <p className="alert alert-error" role="alert">
          {actionError}
        </p>
      )}
      {notice && (
        <p className="alert alert-info" role="status">
          {notice}
        </p>
      )}

      {/* An edit anywhere on the page ends the notice of the last save */}
      <div className="profile-columns" onChange={() => setNotice(null)}>
        <div className="profile-column">
          <section className="card" aria-labelledby="profile-account-title">
            <header className="card-header">
              <span className="card-icon" aria-hidden="true">
                <UserIcon />
              </span>
              <div>
                <h2 id="profile-account-title">{t.profile.account}</h2>
                <p className="card-lead">{t.profile.accountLead}</p>
              </div>
            </header>
            {settings ? (
              <ProfileAccount key={settings.view.version} csrf={csrf} email={email} settings={settings.view} etag={settings.etag} onSaved={saved} onFailed={failed} />
            ) : (
              <p className="note loading-line">{t.profile.loadingAccount}</p>
            )}
          </section>

          <section className="card" aria-labelledby="profile-settings-title">
            <header className="card-header">
              <span className="card-icon" aria-hidden="true">
                <SettingsIcon />
              </span>
              <div>
                <h2 id="profile-settings-title">{t.profile.settings}</h2>
                <p className="card-lead">{t.profile.settingsLead}</p>
              </div>
            </header>
            {settings ? (
              <ProfileSettings
                key={settings.view.version}
                csrf={csrf}
                settings={settings.view}
                etag={settings.etag}
                neptunLinked={neptunLinked}
                onSaved={saved}
                onFailed={failed}
              />
            ) : (
              <p className="note loading-line">{t.profile.loadingSettings}</p>
            )}
          </section>
        </div>

        <div className="profile-column">
          <section className="card" aria-labelledby="profile-modules-title">
            <header className="card-header">
              <span className="card-icon" aria-hidden="true">
                <DatabaseIcon />
              </span>
              <div>
                <h2 id="profile-modules-title">{t.profile.modules}</h2>
                <p className="card-lead">{t.profile.modulesLead}</p>
              </div>
            </header>
            {modules ? (
              <ProfileModules
                csrf={csrf}
                modules={modules}
                onChanged={async () => {
                  await Promise.all([loadModules(), loadFacts()]);
                }}
              />
            ) : (
              <p className="note loading-line">{t.profile.loadingModules}</p>
            )}
            <h3 className="profile-facts-title">{t.profile.facts}</h3>
            {facts ? <ProfileFacts csrf={csrf} facts={facts} onChanged={loadFacts} /> : <p className="note loading-line">{t.profile.loadingFacts}</p>}
          </section>

          <ProfilePassword csrf={csrf} />
        </div>
      </div>

      <ProfileDeletion csrf={csrf} />
    </div>
  );
}
