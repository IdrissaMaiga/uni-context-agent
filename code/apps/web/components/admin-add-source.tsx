'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CSRF_FIELD } from '../lib/auth/csrf.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import type { Messages } from '../lib/i18n/messages.ts';
import { CloseIcon, LinkIcon, PastedTextIcon, PlusIcon, UploadIcon } from './icons.tsx';

// The "Add source" dialog of the admin area (architecture.md, Section 3.1), with the three ways
// NotebookLM offers: upload a file (the system gives it its address), paste a link (the address
// alone: the type is detected, and a link is one source), and paste text. Each mode is a plain form that posts to POST /api/admin/sources and comes back with a
// redirect, so it works without script; the page opens the dialog in a mode when its address
// carries `?add=upload|link|text`, which is also the link a page without script follows.

export type AddMode = 'upload' | 'link' | 'text';
type AdminT = Messages['admin'];

const CATEGORY_KEYS = ['regulation', 'curriculum', 'subject_sheet', 'timetable', 'calendar', 'procedure'] as const;

const ACCEPT =
  '.pdf,.docx,.xlsx,.html,.htm,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/html,text/plain,text/markdown';

function Hidden({ csrf, next }: { csrf: string; next: string }) {
  return (
    <>
      <input type="hidden" name={CSRF_FIELD} value={csrf} />
      <input type="hidden" name="next" value={next} />
    </>
  );
}

function CategoryField({ name, ta }: { name: string; ta: AdminT }) {
  return (
    <label className="field">
      <span className="field-label">{ta.forms.category}</span>
      <select name={name} defaultValue="">
        <option value="">{ta.components.procedureDefault}</option>
        {CATEGORY_KEYS.map(key => (
          <option key={key} value={key}>
            {ta.components.categories[key] ?? key}
          </option>
        ))}
      </select>
    </label>
  );
}

function LanguageField({ name, ta }: { name: string; ta: AdminT }) {
  return (
    <label className="field">
      <span className="field-label">{ta.forms.language}</span>
      <select name={name} defaultValue="">
        <option value="">{ta.components.detectFromText}</option>
        <option value="hu">{ta.components.hungarian}</option>
        <option value="en">{ta.components.english}</option>
      </select>
    </label>
  );
}

function ProgrammesField({ name, ta }: { name: string; ta: AdminT }) {
  return (
    <label className="field">
      <span className="field-label">{ta.forms.programmes}</span>
      <textarea name={name} rows={2} placeholder={ta.components.programmesPlaceholder} />
    </label>
  );
}

// A tag of the library as the dialog offers it: its label in the page language
export interface DialogTag {
  id: string;
  label: string;
}

function TagChoice({ tags, ta }: { tags: readonly DialogTag[]; ta: AdminT }) {
  if (tags.length === 0) return null;
  return (
    <fieldset className="admin-fieldset admin-fieldset-inline">
      <legend>{ta.components.tagsOptional}</legend>
      {tags.map(tag => (
        <label key={tag.id} className="admin-check">
          <input type="checkbox" name="tagIds" value={tag.id} />
          <span>{tag.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function UploadForm({ csrf, limit, ta }: { csrf: string; limit: string; ta: AdminT }) {
  const tc = ta.components;
  return (
    <form method="post" action="/api/admin/sources" encType="multipart/form-data" className="admin-form" aria-labelledby="add-source-upload">
      <Hidden csrf={csrf} next="/admin/sources?add=upload" />
      <input type="hidden" name="kind" value="upload" />
      <p className="field-hint" id="add-source-upload">
        {tc.uploadHint}
      </p>
      <label className="field">
        <span className="field-label">{tc.file}</span>
        <input type="file" name="file" required accept={ACCEPT} />
        <span className="field-hint">{tc.fileHint(limit)}</span>
      </label>
      <label className="field">
        <span className="field-label">{tc.nameOptional}</span>
        <input name="name" maxLength={200} placeholder={tc.namePlaceholder} />
      </label>
      <details className="admin-details">
        <summary>{tc.moreSettings}</summary>
        <div className="admin-form">
          <label className="field">
            <span className="field-label">{tc.titleLabel}</span>
            <input name="title" maxLength={300} placeholder={tc.titlePlaceholder} />
          </label>
          <div className="admin-form-row">
            <CategoryField name="documentType" ta={ta} />
            <LanguageField name="language" ta={ta} />
          </div>
          <ProgrammesField name="programmes" ta={ta} />
          <label className="field">
            <span className="field-label">{ta.forms.validityRule}</span>
            <input name="validity" maxLength={30} placeholder={ta.forms.validityPlaceholder} pattern="(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?" />
          </label>
        </div>
      </details>
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {tc.uploadAndAdd}
        </button>
      </div>
    </form>
  );
}

function LinkForm({ csrf, tags, ta }: { csrf: string; tags: readonly DialogTag[]; ta: AdminT }) {
  const tc = ta.components;
  return (
    <form method="post" action="/api/admin/sources" className="admin-form" aria-labelledby="add-source-link">
      <Hidden csrf={csrf} next="/admin/sources?add=link" />
      <input type="hidden" name="form" value="link" />
      <p className="field-hint" id="add-source-link">
        {tc.linkHint}
      </p>
      <label className="field">
        <span className="field-label">{tc.addressLabel}</span>
        <input name="location" type="url" required maxLength={2000} placeholder="https://nik.uni-obuda.hu/..." />
      </label>
      <label className="field">
        <span className="field-label">{tc.titleOptional}</span>
        <input name="title" maxLength={200} placeholder={tc.titleOptionalPlaceholder} />
      </label>
      <TagChoice tags={tags} ta={ta} />
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {tc.addSourceSubmit}
        </button>
      </div>
    </form>
  );
}

function TextForm({ csrf, ta }: { csrf: string; ta: AdminT }) {
  const tc = ta.components;
  return (
    <form method="post" action="/api/admin/sources" className="admin-form" aria-labelledby="add-source-text">
      <Hidden csrf={csrf} next="/admin/sources?add=text" />
      <input type="hidden" name="kind" value="text" />
      <p className="field-hint" id="add-source-text">
        {tc.textHint}
      </p>
      <label className="field">
        <span className="field-label">{tc.titleLabel}</span>
        <input name="title" required maxLength={300} placeholder={tc.textTitlePlaceholder} />
      </label>
      <label className="field">
        <span className="field-label">{tc.textLabel}</span>
        <textarea name="text" required rows={10} maxLength={200000} placeholder={tc.textPlaceholder} />
        <span className="field-hint">{tc.textMaxHint(200000)}</span>
      </label>
      <fieldset className="admin-fieldset admin-fieldset-inline">
        <legend>{tc.format}</legend>
        <label className="admin-check">
          <input type="radio" name="format" value="txt" defaultChecked />
          <span>{tc.plainText}</span>
        </label>
        <label className="admin-check">
          <input type="radio" name="format" value="md" />
          <span>{tc.markdown}</span>
        </label>
      </fieldset>
      <details className="admin-details">
        <summary>{tc.moreSettings}</summary>
        <div className="admin-form">
          <div className="admin-form-row">
            <CategoryField name="documentType" ta={ta} />
            <LanguageField name="language" ta={ta} />
          </div>
          <ProgrammesField name="programmes" ta={ta} />
        </div>
      </details>
      <label className="admin-check">
        <input type="checkbox" name="isPublic" value="true" />
        <span>{tc.publicLabel}</span>
      </label>
      <div className="admin-form-actions">
        <button type="submit" className="button button-primary">
          {tc.addText}
        </button>
      </div>
    </form>
  );
}

const ICONS = { upload: UploadIcon, link: LinkIcon, text: PastedTextIcon } as const;

const ADD_MODES: readonly AddMode[] = ['upload', 'link', 'text'];

export function AddSourceDialog({ csrf, initial, limit, tags = [] }: { csrf: string; initial: AddMode | null; limit: string; tags?: readonly DialogTag[] }) {
  const { t } = useI18n();
  const ta = t.admin;
  const tc = ta.components;
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<AddMode>(initial ?? 'upload');

  useEffect(() => {
    const element = dialog.current;
    if (initial && element && !element.open && typeof element.showModal === 'function') element.showModal();
  }, [initial]);

  const open = () => dialog.current?.showModal?.();
  const close = () => {
    dialog.current?.close();
    opener.current?.focus();
  };

  const modeLabels: Record<AddMode, string> = { upload: tc.modes.upload, link: tc.modes.link, text: tc.modes.text };

  // The arrow keys move between the modes, as in a tab list
  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const nextIndex = (index + (event.key === 'ArrowRight' ? 1 : ADD_MODES.length - 1)) % ADD_MODES.length;
    const next = ADD_MODES[nextIndex]!;
    setMode(next);
    document.getElementById(`add-tab-${next}`)?.focus();
  }

  return (
    <>
      <button type="button" className="button button-primary" onClick={open} ref={opener}>
        <PlusIcon size={16} />
        <span>{tc.addSourceTitle}</span>
      </button>
      <dialog ref={dialog} className="add-source-dialog" aria-labelledby="add-source-title" onClose={() => opener.current?.focus()}>
        <header className="add-source-head">
          <h2 id="add-source-title">{tc.addSourceTitle}</h2>
          <button type="button" className="icon-button" onClick={close} aria-label={tc.close}>
            <CloseIcon />
          </button>
        </header>
        <div className="add-source-tabs" role="tablist" aria-label={tc.howToAdd}>
          {ADD_MODES.map((m, index) => {
            const Icon = ICONS[m];
            return (
              <button
                key={m}
                type="button"
                role="tab"
                id={`add-tab-${m}`}
                aria-selected={mode === m}
                aria-controls={`add-panel-${m}`}
                tabIndex={mode === m ? 0 : -1}
                className="add-source-tab"
                onClick={() => setMode(m)}
                onKeyDown={event => onTabKey(event, index)}
              >
                <Icon size={20} />
                <span>{modeLabels[m]}</span>
              </button>
            );
          })}
        </div>
        {ADD_MODES.map(m => (
          <div key={m} role="tabpanel" id={`add-panel-${m}`} aria-labelledby={`add-tab-${m}`} hidden={mode !== m} className="add-source-panel">
            {m === 'upload' ? <UploadForm csrf={csrf} limit={limit} ta={ta} /> : m === 'link' ? <LinkForm csrf={csrf} tags={tags} ta={ta} /> : <TextForm csrf={csrf} ta={ta} />}
          </div>
        ))}
      </dialog>
    </>
  );
}
