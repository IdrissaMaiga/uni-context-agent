'use client';

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { MAX_TITLE_LENGTH, type ConversationListItem } from '../lib/chat/shapes.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import { formatDateTime } from '../lib/i18n/messages.ts';
import { useShell } from './app-shell.tsx';
import { ExportMenu } from './export-menu.tsx';
import { CheckIcon, CloseIcon, PencilIcon, PlusIcon, SearchIcon, TrashIcon } from './icons.tsx';

// The list of the student's own conversations in the sidebar of the chat (architecture.md, Section
// 3.1), newest first, with the new-conversation action, the export of every conversation, a search
// over the titles, a rename in place, and a delete action that asks for confirmation before the
// conversation, its messages and its ratings are removed. The list holds every conversation of the
// student (GET /api/conversations is not paginated), so the search filters it in the browser. On a
// narrow screen a choice closes the sidebar.

// The conversations whose title holds the query, case and accents as typed, in the list's order
export function filterConversations<T extends { title: string | null }>(conversations: readonly T[], query: string, untitled: string): T[] {
  const needle = query.trim().toLocaleLowerCase('hu');
  if (needle === '') return [...conversations];
  return conversations.filter(conversation => (conversation.title ?? untitled).toLocaleLowerCase('hu').includes(needle));
}

export function ConversationList({
  conversations,
  activeId,
  busy,
  canStart,
  onNew,
  onOpen,
  onRename,
  onDelete,
  onError
}: {
  conversations: readonly ConversationListItem[];
  activeId: string | null;
  busy: boolean;
  // False while the chat already shows an empty new conversation
  canStart: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
  // True when the new title was saved
  onRename: (id: string, title: string) => Promise<boolean>;
  onDelete: (id: string) => void;
  onError: (message: string) => void;
}) {
  const { locale, t } = useI18n();
  const tc = t.conversations;
  const { closeMenu } = useShell();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const searchId = useId();
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const shown = filterConversations(conversations, query, t.chat.untitled);

  // A new search ends a rename in progress, which the filter may hide, and with it the lock on the
  // other rows' rename buttons; the focus stays in the search field
  function search(value: string) {
    setQuery(value);
    if (editing === null) return;
    setEditing(null);
    setDraft('');
  }

  function startEdit(conversation: ConversationListItem) {
    setEditing(conversation.id);
    setDraft(conversation.title ?? '');
  }

  function stopEdit(id: string) {
    setEditing(null);
    setDraft('');
    requestAnimationFrame(() => editButtons.current.get(id)?.focus());
  }

  async function save(event: FormEvent, id: string) {
    event.preventDefault();
    const title = draft.replace(/\s+/gu, ' ').trim();
    if (title === '' || saving) return;
    if (title === (conversations.find(conversation => conversation.id === id)?.title ?? '')) {
      stopEdit(id);
      return;
    }
    setSaving(true);
    const saved = await onRename(id, title);
    setSaving(false);
    if (saved) stopEdit(id);
  }

  function escape(event: KeyboardEvent, id: string) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    stopEdit(id);
  }

  return (
    <nav className="conversation-panel" aria-label={tc.label}>
      <button
        type="button"
        className="button button-primary button-block new-conversation"
        onClick={() => {
          onNew();
          closeMenu();
        }}
        disabled={busy || !canStart}
      >
        <PlusIcon />
        {tc.new}
      </button>
      <div className="sidebar-row">
        <h2 className="sidebar-label">{tc.heading}</h2>
        {conversations.length > 0 && <ExportMenu variant="sidebar" disabled={busy} onError={onError} />}
      </div>
      {conversations.length > 0 && (
        <div className="conversation-search" role="search">
          <label className="visually-hidden" htmlFor={searchId}>
            {tc.search}
          </label>
          <SearchIcon size={14} aria-hidden="true" />
          <input id={searchId} type="search" value={query} placeholder={tc.searchPlaceholder} maxLength={200} autoComplete="off" onChange={event => search(event.target.value)} />
        </div>
      )}
      {conversations.length === 0 ? (
        <p className="sidebar-empty">{tc.empty}</p>
      ) : shown.length === 0 ? (
        <p className="sidebar-empty" role="status">
          {tc.noMatch}
        </p>
      ) : (
        <ul className="conversation-list">
          {shown.map(conversation => {
            const title = conversation.title ?? t.chat.untitled;
            const active = conversation.id === activeId;
            if (editing === conversation.id) {
              return (
                <li key={conversation.id} className={`editing${active ? ' active' : ''}`}>
                  <form className="rename" onSubmit={event => void save(event, conversation.id)} onKeyDown={event => escape(event, conversation.id)}>
                    <input
                      aria-label={tc.renameField}
                      value={draft}
                      maxLength={MAX_TITLE_LENGTH}
                      required
                      autoFocus
                      disabled={saving}
                      onChange={event => setDraft(event.target.value)}
                    />
                    <button type="submit" className="icon-button" aria-label={tc.renameSave} title={tc.renameSave} disabled={saving || draft.trim() === ''}>
                      <CheckIcon size={16} />
                    </button>
                    <button type="button" className="icon-button" aria-label={tc.renameCancel} title={tc.renameCancel} disabled={saving} onClick={() => stopEdit(conversation.id)}>
                      <CloseIcon size={16} />
                    </button>
                  </form>
                </li>
              );
            }
            return (
              <li key={conversation.id} className={active ? 'active' : undefined}>
                <button
                  type="button"
                  className="open"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => {
                    onOpen(conversation.id);
                    closeMenu();
                  }}
                  disabled={busy}
                >
                  <span className="title">{title}</span>
                  <span className="meta">{tc.meta(formatDateTime(conversation.updatedAt, locale), conversation.messageCount)}</span>
                </button>
                <button
                  type="button"
                  className="icon-button rename-button"
                  aria-label={tc.renameLabel(title)}
                  title={tc.rename}
                  ref={element => {
                    if (element) editButtons.current.set(conversation.id, element);
                    else editButtons.current.delete(conversation.id);
                  }}
                  onClick={() => startEdit(conversation)}
                  disabled={busy || editing !== null}
                >
                  <PencilIcon size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button delete"
                  aria-label={tc.deleteLabel(title)}
                  title={tc.delete}
                  onClick={() => onDelete(conversation.id)}
                  disabled={busy}
                >
                  <TrashIcon size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
