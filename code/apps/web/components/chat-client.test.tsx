// @vitest-environment happy-dom
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent, SourceEntry } from '@rag/generation/events';
import { encodeEvent } from '@rag/generation/sse';
import type { ConversationListResponse, ConversationMessage, ConversationResponse } from '../lib/chat/shapes.ts';
import { ChatClient } from './chat-client.tsx';

// The chat page in a document, with the routes stubbed: no server, nothing streamed

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<() => void> = [];

async function mount(element: ReactElement) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
}

afterEach(() => {
  while (mounted.length > 0) mounted.pop()!();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 0))));
const click = (element: Element | null | undefined) => act(async () => (element as HTMLElement).click());

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

function stubRoutes(answers: Record<string, () => Response>) {
  const paths: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    paths.push(path);
    const answer = answers[path];
    if (!answer) throw new Error(`no answer for ${path}`);
    return answer();
  });
  return paths;
}

const AT = '2026-10-19T10:00:00.000Z';

const source = (citation: number, title: string): SourceEntry => ({
  citation,
  chunkId: `chunk-${title}`,
  documentId: 'doc',
  documentVersionId: 'ver',
  title,
  headingPath: [],
  sectionNumber: null,
  page: null,
  url: 'https://uni.test/calendar',
  validFrom: null,
  validTo: null,
  text: `Text of ${title}`
});

const message = (id: string, role: ConversationMessage['role'], text: string, citedSources: SourceEntry[] | null): ConversationMessage => ({
  id,
  role,
  text,
  language: role === 'user' ? null : 'en',
  branch: role === 'user' ? null : 'document',
  citedSources,
  createdAt: AT,
  rating: null,
  comment: null,
  stub: false,
  notice: false
});

const list: ConversationListResponse = { conversations: [{ id: 'c1', title: 'Exam period', updatedAt: AT, messageCount: 4 }] };
const conversation: ConversationResponse = {
  id: 'c1',
  title: 'Exam period',
  messages: [
    message('q1', 'user', 'Mikor kezdődik a vizsgaidőszak?', null),
    message('a1', 'assistant', 'December 14-én [1].', [source(1, 'Tanulmányi naptár')]),
    message('q2', 'user', 'When does the exam period start?', null),
    message('a2', 'assistant', 'On 14 December [1].', [source(1, 'Academic calendar')])
  ]
};

const panelTitles = (container: HTMLElement) => Array.from(container.querySelectorAll('#sources-panel .sources li')).map(item => item.querySelector('a')!.firstChild!.textContent);
const pressed = (container: HTMLElement) => Array.from(container.querySelectorAll('button.sources-toggle')).map(button => button.getAttribute('aria-pressed'));

describe('chat client', () => {
  it('selects the answer whose sources the panel shows with a button, and still with a click on the exchange', async () => {
    const paths = stubRoutes({ '/api/conversations': () => json(list), '/api/conversations/c1': () => json(conversation) });
    const container = await mount(<ChatClient csrf="token" />);
    await settle();
    expect(paths).toEqual(['/api/conversations']);

    await click(container.querySelector('.conversation-list button.open'));
    await settle();
    expect(paths).toEqual(['/api/conversations', '/api/conversations/c1']);

    // The last answer is selected when a conversation opens
    const articles = container.querySelectorAll('article.turn');
    expect(articles).toHaveLength(2);
    expect(articles[1]!.classList.contains('selected')).toBe(true);
    expect(panelTitles(container)).toEqual(['Academic calendar']);

    // Each answer has a visible, labelled button that selects it; a keyboard reaches it
    const buttons = container.querySelectorAll<HTMLButtonElement>('button.sources-toggle');
    expect(buttons).toHaveLength(2);
    expect(Array.from(buttons).map(button => button.textContent)).toEqual(['Sources', 'Sources']);
    expect(Array.from(buttons).map(button => button.getAttribute('aria-controls'))).toEqual(['sources-panel', 'sources-panel']);
    expect(pressed(container)).toEqual(['false', 'true']);

    await click(buttons[0]);
    expect(pressed(container)).toEqual(['true', 'false']);
    expect(container.querySelectorAll('article.turn')[0]!.classList.contains('selected')).toBe(true);
    expect(panelTitles(container)).toEqual(['Tanulmányi naptár']);

    // The click anywhere on the exchange stays as a convenience
    await click(container.querySelectorAll('article.turn')[1]!.querySelector('.answer'));
    expect(pressed(container)).toEqual(['false', 'true']);
    expect(panelTitles(container)).toEqual(['Academic calendar']);
  });

  it('ends a rename when the search changes, so that no hidden row keeps the rename buttons locked', async () => {
    stubRoutes({ '/api/conversations': () => json({ conversations: [...list.conversations, { id: 'c2', title: 'Erasmus', updatedAt: AT, messageCount: 2 }] }) });
    const container = await mount(<ChatClient csrf="token" />);
    await settle();
    await click(container.querySelector('.conversation-list button.rename-button'));
    expect(container.querySelector('form.rename')).not.toBeNull();
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button.rename-button')).map(button => button.disabled)).toEqual([true]);
    const search = container.querySelector<HTMLInputElement>('.conversation-search input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'eras');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('form.rename')).toBeNull();
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button.rename-button')).map(button => button.disabled)).toEqual([false]);
  });

  it('gives a failed exchange no sources button', async () => {
    const unanswered: ConversationResponse = { id: 'c1', title: null, messages: [message('q1', 'user', 'Lost question', null)] };
    stubRoutes({ '/api/conversations': () => json(list), '/api/conversations/c1': () => json(unanswered) });
    const container = await mount(<ChatClient csrf="token" />);
    await settle();
    await click(container.querySelector('.conversation-list button.open'));
    await settle();
    expect(container.querySelectorAll('article.turn')).toHaveLength(1);
    expect(container.querySelector('article.turn .alert')?.textContent).toBe('No answer was stored for this question.');
    expect(container.querySelectorAll('button.sources-toggle')).toHaveLength(0);
  });
});

describe('sources of the chat', () => {
  it('shows no source list and asks over every source', async () => {
    const bodies: unknown[] = [];
    const paths: string[] = [];
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      paths.push(path);
      if (path === '/api/conversations') return json({ conversations: [] });
      if (path === '/api/chat') {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ title: 'Service unavailable', status: 503 }), { status: 503, headers: { 'content-type': 'application/problem+json' } });
      }
      throw new Error(`no answer for ${path}`);
    });
    const container = await mount(<ChatClient csrf="token" />);
    await settle();
    expect(container.querySelector('.picker-panel, .picker-toggle')).toBeNull();
    const field = container.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Mikor van a vizsgaidőszak?');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => void container.querySelector('form.composer')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await settle();
    expect(bodies).toEqual([{ question: 'Mikor van a vizsgaidőszak?' }]);
    expect(paths).not.toContain('/api/sources');
  });
});

// A streamed answer as the chat route sends it; with `hang`, the stream stays open until the
// request is aborted, as a long answer does
function streamed(events: ChatEvent[], signal: AbortSignal | null | undefined, hang = false): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(encodeEvent(event)));
      if (!hang) controller.close();
      else signal?.addEventListener('abort', () => controller.error(new DOMException('The request was aborted.', 'AbortError')));
    }
  });
  // A plain object: the chat reads only the status, the headers and the body
  return { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream', 'x-conversation-id': 'c9' }), body, json: async () => null } as unknown as Response;
}

async function typeAndAsk(container: HTMLElement, text: string) {
  const field = container.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => void container.querySelector('form.composer')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await settle();
}

describe('stop, ask again and copy', () => {
  it('stops a streaming answer, asks the same question again, copies the answer and clears an earlier notice', async () => {
    const asked: string[] = [];
    let lists = 0;
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      // The first load of the list fails, which leaves a notice on the page
      if (path === '/api/conversations') return lists++ === 0 ? new Response('{}', { status: 503 }) : json({ conversations: [] });
      if (path === '/api/chat') {
        asked.push((JSON.parse(String(init?.body)) as { question: string }).question);
        if (asked.length === 1) return streamed([{ type: 'sources', sources: [] }, { type: 'text-delta', text: 'Az első mondat. ' }], init?.signal, true);
        return streamed(
          [
            { type: 'sources', sources: [source(1, 'Academic calendar')] },
            { type: 'text-delta', text: 'On 14 December [1].' },
            { type: 'done', messageId: '0199d000-0000-7000-8000-0000000000a1', provider: 'p', model: 'm', branch: 'document', outcome: 'answer', citations: [1], neptun: false }
          ],
          init?.signal
        );
      }
      throw new Error(`no answer for ${path}`);
    });
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const container = await mount(<ChatClient csrf="token" />);
    await settle();
    const notice = () => container.querySelector('.chat-column > .alert-error');
    expect(notice()).not.toBeNull();

    await typeAndAsk(container, 'When does the exam period start?');
    // While the answer streams, the send button is a Stop button
    const stop = container.querySelector<HTMLButtonElement>('button.stop-button');
    expect(stop?.getAttribute('title')).toBe('Stop the answer');
    await click(stop);
    await settle();
    expect(container.querySelector('article.turn .alert')?.textContent).toBe('You stopped this answer.');
    expect(container.querySelector('button.stop-button')).toBeNull();
    // The question went through before it was stopped, so the earlier notice is gone
    expect(notice()).toBeNull();

    await click(container.querySelector('button.retry-button'));
    await settle();
    expect(asked).toEqual(['When does the exam period start?', 'When does the exam period start?']);
    // The stopped exchange gives way to the new one
    expect(container.querySelectorAll('article.turn')).toHaveLength(1);
    expect(container.querySelector('article.turn .answer')?.textContent).toContain('On 14 December');

    const copy = container.querySelector<HTMLButtonElement>('button.copy-button')!;
    expect(copy.textContent).toBe('Copy');
    await click(copy);
    await settle();
    expect(writeText).toHaveBeenCalledWith('On 14 December [1].');
    expect(container.querySelector('button.copy-button')?.textContent).toBe('Copied');
    // Announced politely as well, in a live region that was there before the copy
    expect(container.querySelector('form.composer [role=status][aria-live=polite]')?.textContent).toBe('Copied');
  });

  it('keeps the keyboard focus off the page body when the Stop button turns back into Send', async () => {
    let finish: () => void = () => undefined;
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/conversations') return json({ conversations: [] });
      if (path === '/api/chat') {
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(encodeEvent({ type: 'sources', sources: [] })));
            controller.enqueue(encoder.encode(encodeEvent({ type: 'text-delta', text: 'On 14 December.' })));
            finish = () => {
              controller.enqueue(
                encoder.encode(encodeEvent({ type: 'done', messageId: '0199d000-0000-7000-8000-0000000000a2', provider: 'p', model: 'm', branch: 'document', outcome: 'answer', citations: [], neptun: false }))
              );
              controller.close();
            };
          }
        });
        return { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream', 'x-conversation-id': 'c9' }), body, json: async () => null } as unknown as Response;
      }
      throw new Error(`no answer for ${path}`);
    });
    const container = await mount(<ChatClient csrf="token" />);
    await settle();
    await typeAndAsk(container, 'When does the exam period start?');
    const button = container.querySelector<HTMLButtonElement>('form.composer button.send-button')!;
    expect(button.classList.contains('stop-button')).toBe(true);
    await act(async () => button.focus());
    await act(async () => finish());
    await settle();
    // The same element is the Send button now, disabled with an empty field, so the focus is in the field
    expect(container.querySelector('form.composer button.send-button')).toBe(button);
    expect(button.classList.contains('stop-button')).toBe(false);
    expect(document.activeElement).toBe(container.querySelector('textarea'));
  });
});

describe('stored answers that are not answers', () => {
  it('says plainly that a personal answer is no longer available, without sources or rating, and shows a stored notice with a retry', async () => {
    const stored: ConversationResponse = {
      id: 'c1',
      title: 'Grades',
      messages: [
        message('q1', 'user', 'What are my grades?', null),
        { ...message('a1', 'assistant', 'This answer came from your own Neptun record and is kept for this session only.', null), branch: 'personal', stub: true },
        message('q2', 'user', 'When does the exam period start?', null),
        { ...message('a2', 'assistant', 'The answering model is not available at the moment. Please try again later.', null), notice: true }
      ]
    };
    stubRoutes({ '/api/conversations': () => json(list), '/api/conversations/c1': () => json(stored) });
    const container = await mount(<ChatClient csrf="token" />);
    await settle();
    await click(container.querySelector('.conversation-list button.open'));
    await settle();
    const [personal, notice] = Array.from(container.querySelectorAll('article.turn'));
    expect(personal!.querySelector('.answer.stub')?.textContent).toContain('no longer available here');
    expect(personal!.querySelector('button.sources-toggle')).toBeNull();
    expect(personal!.querySelector('.rating')).toBeNull();
    expect(notice!.querySelector('.alert')?.textContent).toBe('The answering model is not available at the moment. Please try again later.');
    expect(notice!.querySelector('.rating')).toBeNull();
    expect(notice!.querySelector('button.retry-button')?.textContent).toBe('Ask again');
  });
});
