'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { ChatEvent, SourceEntry } from '@rag/generation/events';
import { readEventStream } from '@rag/generation/sse';
import type { Language } from '@rag/shared';
import { fetchWithSession } from '../lib/auth/client.ts';
import { CONVERSATION_ID_HEADER, type ConversationListItem, type ConversationListResponse, type ConversationResponse } from '../lib/chat/shapes.ts';
import { applyEvent, failTurn, newTurn, rateTurn, turnsFromStored, type ChatTurn } from '../lib/chat/state.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import { guessLanguage } from '../lib/i18n/detect.ts';
import { responseProblemText, serverText } from '../lib/i18n/messages.ts';
import { AnswerMarkdown } from './answer-markdown.tsx';
import { AppShell } from './app-shell.tsx';
import { ConversationList } from './conversation-list.tsx';
import { ExportMenu } from './export-menu.tsx';
import { AlertIcon, BookIcon, CheckIcon, CloseIcon, CopyIcon, DatabaseIcon, ExternalIcon, LogoMark, RefreshIcon, SendIcon, StopIcon, TextIcon } from './icons.tsx';
import { documentLink, passageLink } from './passage-link.ts';
import { RatingControl } from './rating-control.tsx';
import { useDialogFocus, useMediaQuery } from './use-dialog-focus.ts';

// The chat with its sources panel and the list of stored conversations (architecture.md, Section
// 3.1). Answers stream over server-sent events from POST /api/chat; a question in an open
// conversation carries its id, and a new conversation takes the id the response names. Opening a
// stored conversation loads its messages with the sources of each answer; every completed answer
// carries the rating control, an error notice none. The panel shows the sources of the selected
// answer: each answer has a "Sources" button that selects it, a click anywhere on the exchange does
// the same, and a numbered citation in the text selects it and points at the matching source. Each
// source card links to the document at the passage and shows the passage the answer used. On a
// wide screen the panel is a column beside the chat; on a narrow one it opens as a modal sheet from
// the bottom. An open conversation has a header with its title and its export. A question searches
// every served source; the student never chooses them, and sees only the ones an answer used, or,
// for a not-found answer, the closest ones it names.
//
// While an answer streams, the send button becomes a Stop button that aborts the request (the server
// ends the generation with it). A failed or stopped exchange offers to ask the same question again;
// a finished answer can be copied. A personal answer whose text has left the session shows a plain
// sentence instead, without sources or rating, and a stored error notice shows as a notice.
//
// Accessibility (Section 3.1): every question and answer carries its own lang attribute, the stored
// language of the turn or, while it streams, the language its text reads as; only the answer being
// streamed is announced, sentence by sentence, through one polite live region, not the whole list.

// Questions of the empty chat, which fill the question field when chosen
const EXAMPLES = [
  { lang: 'hu', text: 'Mikor kezdődik a vizsgaidőszak ebben a félévben?' },
  { lang: 'en', text: 'How many credits do I need before I can register for the final exam?' },
  { lang: 'hu', text: 'Hogyan kérhetek passzív félévet?' },
  { lang: 'en', text: 'Which exams am I registered for this term?' }
] as const;

function SourceItem({ source, highlighted }: { source: SourceEntry; highlighted: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const passageId = useId();
  const where = [source.headingPath.join(' › '), source.sectionNumber && `§ ${source.sectionNumber}`].filter(Boolean).join(', ');
  const validity = source.validFrom || source.validTo ? t.sources.valid(source.validFrom, source.validTo) : null;
  const href = documentLink(source);
  const passage = passageLink(source);
  return (
    <li id={`source-${source.citation}`} className={highlighted ? 'source-card highlighted' : 'source-card'}>
      <div className="source-top">
        <span className="source-num" aria-hidden="true">
          {source.citation}
        </span>
        <span className="visually-hidden">[{source.citation}]</span>
        {href ? (
          <a className="source-title" href={href} target="_blank" rel="noreferrer">
            {source.title}
            <ExternalIcon size={13} />
            <span className="visually-hidden"> {t.sources.newTab}</span>
          </a>
        ) : (
          <span className="source-title">{source.title}</span>
        )}
      </div>
      {where && <p className="source-where">{where}</p>}
      {(source.page !== null || validity) && (
        <p className="source-tags">
          {source.page !== null && <span className="tag">{t.sources.page(source.page)}</span>}
          {validity && <span className="tag">{validity}</span>}
        </p>
      )}
      <div className="source-actions">
        <button type="button" className="source-action" aria-expanded={open} aria-controls={passageId} onClick={() => setOpen(current => !current)}>
          <TextIcon size={14} />
          {open ? t.sources.hidePassage : t.sources.showPassage}
        </button>
        {passage && (
          <a className="source-action" href={passage.href} target="_blank" rel="noreferrer">
            <ExternalIcon size={13} />
            {passage.kind === 'page' && source.page !== null ? t.sources.openAtPage(source.page) : t.sources.openPassage}
            <span className="visually-hidden"> {t.sources.newTab}</span>
          </a>
        )}
      </div>
      {/* The passage scrolls past 16rem, so it takes the keyboard focus to be scrolled with the arrow keys */}
      <blockquote id={passageId} className="source-text" hidden={!open} tabIndex={0} aria-label={t.sources.passageLabel(source.citation)}>
        {source.text}
      </blockquote>
    </li>
  );
}

function ToolChips({ tools }: { tools: ChatTurn['tools'] }) {
  const { t } = useI18n();
  if (tools.length === 0) return null;
  return (
    <ul className="tool-chips" aria-label={t.chat.neptunReads}>
      {tools.map((tool, i) => (
        <li key={`${tool.tool}-${i}`} className={`tool-chip tool-${tool.status}`}>
          {tool.status === 'running' ? <span className="spinner" aria-hidden="true" /> : tool.status === 'failed' ? <AlertIcon size={14} /> : <CheckIcon size={14} />}
          <span>{(tool.status === 'running' ? t.chat.toolReading : tool.status === 'failed' ? t.chat.toolFailed : t.chat.toolRead)(t.chat.tools[tool.tool] ?? t.chat.toolAny)}</span>
        </li>
      ))}
    </ul>
  );
}

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="chat-empty">
      <LogoMark size={56} />
      <h2>{t.chat.emptyTitle}</h2>
      <p>{t.chat.emptyText}</p>
      <ul className="examples" aria-label={t.chat.examples}>
        {EXAMPLES.map(example => (
          <li key={example.text}>
            <button type="button" className="example" onClick={() => onPick(example.text)}>
              <span className="example-lang" aria-hidden="true">
                {example.lang.toUpperCase()}
              </span>
              <span lang={example.lang}>{example.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// What the live region reads of answer text: the words, without the Markdown markers and link targets
const spoken = (text: string) => text.replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1').replace(/[*_`#>]+/gu, '');

// The language of a stored message, by id, when the server recorded one
type Languages = ReadonlyMap<string, Language>;

export function ChatClient({ csrf, nav }: { csrf: string; nav?: ReactNode }) {
  const { locale, t } = useI18n();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // The sheet of the sources on a narrow screen, and the source a citation pointed at
  const [sheetOpen, setSheetOpen] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [languages, setLanguages] = useState<Languages>(new Map());
  // The messages the feedback route refused to rate (stored error notices)
  const [unrateable, setUnrateable] = useState<ReadonlySet<string>>(new Set());
  // The turn asked on this page whose answer the live region reads, and what it has read so far
  const [liveId, setLiveId] = useState<string | null>(null);
  const [announced, setAnnounced] = useState<string[]>([]);
  // A citation click, counted, so that a second click on the same citation scrolls to it again
  const [citeTick, setCiteTick] = useState(0);
  // The answer whose text was just copied
  const [copied, setCopied] = useState<string | null>(null);
  const busy = turns.some(turn => turn.status === 'streaming');
  // The request of the answer being streamed, which the Stop button aborts
  const request = useRef<AbortController | null>(null);

  const questionId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  // The one Send and Stop button, and whether the keyboard focus is on it: a blur without a new
  // focus target (the button disabled under the focus) does not count as leaving it
  const sendButton = useRef<HTMLButtonElement>(null);
  const sendFocused = useRef(false);
  const wasBusy = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const sheetClose = useRef<HTMLButtonElement>(null);
  // Follow the stream down unless the student has scrolled up to read
  const following = useRef(true);
  const narrow = useMediaQuery('(max-width: 1199px)');
  const sheetModal = narrow && sheetOpen;
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  useDialogFocus(panel, sheetModal, closeSheet, sheetClose);

  const update = (id: string, change: (turn: ChatTurn) => ChatTurn) => setTurns(current => current.map(turn => (turn.id === id ? change(turn) : turn)));

  async function loadList() {
    try {
      const response = await fetchWithSession('/api/conversations', { headers: { accept: 'application/json' } });
      if (!response.ok) {
        setNotice(await responseProblemText(response, t));
        return;
      }
      const body = (await response.json()) as ConversationListResponse;
      setConversations(body.conversations);
    } catch {
      setNotice(t.chat.listFailed);
    }
  }

  useEffect(() => {
    // Once on load; later loads follow the questions
    void loadList();
  }, []);

  // The question field grows with its text up to a limit, then scrolls
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  }, [question]);

  useEffect(() => {
    const element = scroller.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [turns]);

  // When an answer ends, the Stop button turns back into Send, which is disabled while the field is
  // empty: a focus on it would fall to the page, so it moves to the question field instead
  useEffect(() => {
    if (wasBusy.current && !busy && sendFocused.current) {
      const active = document.activeElement;
      if (active === null || active === document.body || (active === sendButton.current && sendButton.current.disabled)) field.current?.focus();
    }
    wasBusy.current = busy;
  }, [busy]);

  const shown = turns.find(turn => turn.id === selected) ?? turns.at(-1);

  // A citation brings its source into view in the panel, every time it is clicked; on a narrow
  // screen once more after the sheet has slid in, since a hidden sheet does not scroll
  useEffect(() => {
    if (highlight === null) return;
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const reveal = () => document.getElementById(`source-${highlight}`)?.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
    const frame = requestAnimationFrame(reveal);
    const later = narrow ? window.setTimeout(reveal, 300) : undefined;
    return () => {
      cancelAnimationFrame(frame);
      if (later !== undefined) window.clearTimeout(later);
    };
  }, [highlight, shown?.id, citeTick, narrow]);

  function select(id: string) {
    setSelected(id);
    setHighlight(null);
  }

  function showSources(id: string, citation: number | null = null) {
    setSelected(id);
    setHighlight(citation);
    if (citation !== null) setCiteTick(tick => tick + 1);
    setSheetOpen(true);
  }

  function startNew() {
    if (busy) return;
    setTurns([]);
    setActiveId(null);
    setSelected(null);
    setNotice(null);
    setSheetOpen(false);
    setHighlight(null);
    setLiveId(null);
    setAnnounced([]);
    setLanguages(new Map());
    setUnrateable(new Set());
  }

  async function open(id: string) {
    if (busy) return;
    setLoading(true);
    setNotice(null);
    setHighlight(null);
    setSheetOpen(false);
    try {
      const response = await fetchWithSession(`/api/conversations/${id}`, { headers: { accept: 'application/json' } });
      if (!response.ok) {
        setNotice(await responseProblemText(response, t));
        return;
      }
      const body = (await response.json()) as ConversationResponse;
      const loaded = turnsFromStored(body.messages);
      following.current = true;
      setLanguages(new Map(body.messages.flatMap(message => (message.language ? [[message.id, message.language] as const] : []))));
      setTurns(loaded);
      setActiveId(body.id);
      setSelected(loaded.at(-1)?.id ?? null);
      setLiveId(null);
      setAnnounced([]);
    } catch {
      setNotice(t.chat.loadFailed);
    } finally {
      setLoading(false);
    }
  }

  async function rename(id: string, title: string): Promise<boolean> {
    try {
      const response = await fetchWithSession(`/api/conversations/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ title })
      });
      if (!response.ok) {
        setNotice(await responseProblemText(response, t));
        return false;
      }
      const saved = ((await response.json().catch(() => null)) as { title?: unknown } | null)?.title;
      const next = typeof saved === 'string' ? saved : title;
      setConversations(current => current.map(conversation => (conversation.id === id ? { ...conversation, title: next } : conversation)));
      return true;
    } catch {
      setNotice(t.conversations.renameFailed);
      return false;
    }
  }

  async function remove(id: string) {
    if (busy) return;
    const title = conversations.find(conversation => conversation.id === id)?.title ?? t.chat.untitled;
    if (!window.confirm(t.chat.confirmDelete(title))) return;
    try {
      const response = await fetchWithSession(`/api/conversations/${id}`, { method: 'DELETE', headers: { 'x-csrf-token': csrf } });
      if (!response.ok && response.status !== 404) {
        setNotice(await responseProblemText(response, t));
        return;
      }
      setConversations(current => current.filter(conversation => conversation.id !== id));
      if (id === activeId) startNew();
    } catch {
      setNotice(t.chat.deleteFailed);
    }
  }

  // What the live region reads of the streaming answer: each sentence once, as it arrives, and the
  // replacement or the notice that ends it
  function announce(event: ChatEvent) {
    if (event.type === 'text-delta') setAnnounced(current => [...current, spoken(event.text)]);
    else if (event.type === 'done' && event.replace) setAnnounced(current => [...current, spoken(event.replace!.text)]);
  }

  async function send(text: string) {
    if (!text || busy) return;
    const id = crypto.randomUUID();
    const conversationId = activeId;
    const controller = new AbortController();
    request.current = controller;
    following.current = true;
    setTurns(current => [...current, newTurn(id, text)]);
    setSelected(id);
    setHighlight(null);
    setLiveId(id);
    setAnnounced([t.chat.searching]);
    // Ends the exchange unless the done event already did
    const fail = (message: string) => update(id, turn => (turn.status === 'streaming' ? failTurn(turn, message) : turn));
    try {
      const response = await fetchWithSession('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ question: text, ...(conversationId && { conversationId }) }),
        signal: controller.signal
      });
      if (!response.ok || !response.body || !(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
        fail(await responseProblemText(response, t));
        return;
      }
      // The question went through: a notice left by an earlier failure no longer applies
      setNotice(null);
      const returned = response.headers.get(CONVERSATION_ID_HEADER);
      if (returned && returned !== conversationId) setActiveId(returned);
      for await (const streamEvent of readEventStream(response.body)) {
        announce(streamEvent);
        update(id, turn => applyEvent(turn, streamEvent));
      }
      fail(controller.signal.aborted ? t.chat.stopped : t.chat.connectionEnded);
    } catch {
      fail(controller.signal.aborted ? t.chat.stopped : t.common.connectionFailed);
    } finally {
      if (request.current === controller) request.current = null;
      // The list shows the new conversation, or the bumped one, with its message count
      void loadList();
    }
  }

  function ask(event: FormEvent) {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setQuestion('');
    void send(text);
  }

  // The Stop button: the request is aborted, and the server ends the answer with it
  function stop() {
    request.current?.abort();
  }

  // A failed or stopped exchange asks its question once more, as a new exchange at the end
  function retry(turn: ChatTurn) {
    if (busy || loading) return;
    setTurns(current => current.filter(other => other.id !== turn.id));
    void send(turn.question);
  }

  async function copy(turn: ChatTurn) {
    try {
      await navigator.clipboard.writeText(turn.answer);
      setCopied(turn.id);
      window.setTimeout(() => setCopied(current => (current === turn.id ? null : current)), 2000);
    } catch {
      setNotice(t.chat.copyFailed);
    }
  }

  // Enter sends, Shift+Enter starts a new line; a character still being composed is left alone
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  function pick(text: string) {
    setQuestion(text);
    field.current?.focus();
  }

  const questionLanguage = (turn: ChatTurn): Language => languages.get(turn.id) ?? guessLanguage(turn.question, locale);
  const answerLanguage = (turn: ChatTurn): Language => (turn.messageId && languages.get(turn.messageId)) || guessLanguage(turn.answer, questionLanguage(turn));
  const liveTurn = turns.find(turn => turn.id === liveId);
  const activeTitle = conversations.find(conversation => conversation.id === activeId)?.title ?? turns[0]?.question ?? t.chat.untitled;

  const empty = turns.length === 0;
  const classes = ['chat', empty ? 'is-empty' : 'has-turns', sheetOpen ? 'sheet-open' : ''].filter(Boolean).join(' ');

  return (
    <AppShell
      nav={nav}
      sidebar={
        <ConversationList
          conversations={conversations}
          activeId={activeId}
          busy={busy || loading}
          canStart={activeId !== null || turns.length > 0}
          onNew={startNew}
          onOpen={id => void open(id)}
          onRename={rename}
          onDelete={id => void remove(id)}
          onError={setNotice}
        />
      }
    >
      <div className={classes}>
        <section className="chat-main" aria-labelledby="chat-heading">
          <h1 id="chat-heading" className="visually-hidden">
            {t.chat.heading}
          </h1>
          {activeId && (
            <header className="chat-header">
              <h2 className="chat-title" title={activeTitle}>
                {activeTitle}
              </h2>
              <ExportMenu variant="header" conversationId={activeId} disabled={busy} onError={setNotice} />
            </header>
          )}
          <div
            className="chat-scroll"
            ref={scroller}
            onScroll={event => {
              const element = event.currentTarget;
              following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
            }}
          >
            <div className="chat-column">
              {notice && (
                <p className="alert alert-error" role="alert">
                  <AlertIcon />
                  <span>{notice}</span>
                </p>
              )}
              {empty && !loading && <EmptyState onPick={pick} />}
              {empty && loading && (
                <p className="chat-loading" role="status">
                  <span className="spinner" aria-hidden="true" /> {t.common.loading}
                </p>
              )}
              <div className="messages">
                {turns.map(turn => {
                  const isShown = turn.id === shown?.id;
                  const rateable = turn.status === 'done' && turn.messageId !== null && !unrateable.has(turn.messageId);
                  return (
                    <article key={turn.id} className={isShown ? 'turn selected' : 'turn'} onClick={() => select(turn.id)}>
                      <div className="question-row">
                        <p className="question" lang={questionLanguage(turn)}>
                          {turn.question}
                        </p>
                      </div>
                      <div className="answer-row">
                        <span className="answer-avatar" aria-hidden="true">
                          <LogoMark size={30} />
                        </span>
                        <div className="answer-card">
                          <ToolChips tools={turn.tools} />
                          {turn.error ? (
                            <p className="alert alert-error" role={turn.id === liveId ? 'alert' : undefined}>
                              {serverText(turn.error, t)}
                            </p>
                          ) : turn.stub ? (
                            <p className="answer stub">{t.chat.stubGone}</p>
                          ) : (
                            <div className="answer" lang={turn.answer ? answerLanguage(turn) : undefined}>
                              {turn.answer ? (
                                <AnswerMarkdown
                                  text={turn.answer}
                                  sources={turn.sources}
                                  onCite={citation => showSources(turn.id, citation)}
                                  streaming={turn.status === 'streaming'}
                                  tail={turn.status === 'streaming' ? <span className="caret" aria-hidden="true" /> : undefined}
                                />
                              ) : (
                                turn.status === 'streaming' && (
                                  <p>
                                    <span className="typing">{t.chat.searching}</span>
                                  </p>
                                )
                              )}
                            </div>
                          )}
                          {turn.replaced === 'ungrounded' && <p className="answer-note">{t.chat.replaced}</p>}
                          {turn.status === 'error' && (
                            <div className="answer-actions">
                              <button
                                type="button"
                                className="answer-tool retry-button"
                                disabled={busy || loading}
                                onClick={event => {
                                  event.stopPropagation();
                                  retry(turn);
                                }}
                              >
                                <RefreshIcon size={15} />
                                {t.chat.retry}
                              </button>
                            </div>
                          )}
                          {turn.status !== 'error' && !turn.stub && (
                            <div className="answer-actions">
                              <span className="answer-tools">
                                <button
                                  type="button"
                                  className="sources-toggle"
                                  aria-pressed={isShown}
                                  aria-controls="sources-panel"
                                  onClick={event => {
                                    event.stopPropagation();
                                    showSources(turn.id);
                                  }}
                                >
                                  <BookIcon size={15} />
                                  {t.chat.sourcesButton}
                                </button>
                                {turn.status === 'done' && turn.answer !== '' && (
                                  <button
                                    type="button"
                                    className="answer-tool copy-button"
                                    onClick={event => {
                                      event.stopPropagation();
                                      void copy(turn);
                                    }}
                                  >
                                    {copied === turn.id ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                                    {copied === turn.id ? t.chat.copied : t.chat.copy}
                                  </button>
                                )}
                              </span>
                              {rateable && turn.messageId && (
                                <RatingControl
                                  messageId={turn.messageId}
                                  rating={turn.rating}
                                  comment={turn.comment}
                                  csrf={csrf}
                                  onRated={(rating, comment) => update(turn.id, current => rateTurn(current, rating, comment))}
                                  onRefused={() => setUnrateable(current => new Set(current).add(turn.messageId!))}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              {/* The one live region: the answer being streamed, each sentence once */}
              <div className="visually-hidden" aria-live="polite" aria-atomic="false" lang={liveTurn ? answerLanguage(liveTurn) : undefined}>
                {announced.map((part, index) => (
                  <span key={index}>{part} </span>
                ))}
              </div>
            </div>
          </div>
          <form className="composer" onSubmit={ask}>
            <div className="composer-box">
              <label htmlFor={questionId} className="visually-hidden">
                {t.chat.questionLabel}
              </label>
              <textarea
                id={questionId}
                ref={field}
                name="question"
                rows={1}
                maxLength={2000}
                placeholder={t.chat.placeholder}
                value={question}
                onChange={event => setQuestion(event.target.value)}
                onKeyDown={onKeyDown}
                disabled={loading}
              />
              {/* One element for Send and Stop, so that the keyboard focus stays on it when it changes */}
              <button
                ref={sendButton}
                type={busy ? 'button' : 'submit'}
                className={busy ? 'send-button stop-button' : 'send-button'}
                onClick={busy ? stop : undefined}
                disabled={!busy && (loading || question.trim() === '')}
                title={busy ? t.chat.stop : t.chat.ask}
                onFocus={() => {
                  sendFocused.current = true;
                }}
                onBlur={event => {
                  if (event.relatedTarget !== null) sendFocused.current = false;
                }}
              >
                {busy ? <StopIcon size={16} /> : <SendIcon size={18} />}
                <span className="visually-hidden">{busy ? t.chat.stop : t.chat.ask}</span>
              </button>
            </div>
            <p className="composer-note">{t.chat.composerNote}</p>
            {/* A copied answer is announced here, politely; the button shows it as well */}
            <p className="visually-hidden" role="status" aria-live="polite">
              {copied !== null ? t.chat.copied : ''}
            </p>
          </form>
        </section>
        <div className="sheet-backdrop" aria-hidden="true" onClick={closeSheet} />
        <section
          className="sources-panel"
          id="sources-panel"
          ref={panel}
          aria-labelledby="sources-heading"
          role={sheetModal ? 'dialog' : 'complementary'}
          {...(sheetModal && { 'aria-modal': true })}
        >
          <div className="sources-head">
            <h2 id="sources-heading">{t.sources.heading}</h2>
            <button ref={sheetClose} type="button" className="icon-button sheet-close" aria-label={t.sources.close} onClick={closeSheet}>
              <CloseIcon size={18} />
            </button>
          </div>
          <div className="sources-body">
            {shown?.neptun && (
              <p className="provenance">
                <DatabaseIcon size={15} />
                {t.sources.provenance}
              </p>
            )}
            {shown && shown.sources.length > 0 ? (
              <ol className="sources">
                {shown.sources.map(source => (
                  <SourceItem key={`${shown.id}-${source.citation}`} source={source} highlighted={source.citation === highlight} />
                ))}
              </ol>
            ) : (
              !shown?.neptun && (
                <div className="sources-empty">
                  <BookIcon size={22} />
                  <p>{t.sources.empty}</p>
                </div>
              )
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
