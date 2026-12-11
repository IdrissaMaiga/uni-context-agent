// @vitest-environment happy-dom
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SourceEntry } from '@rag/generation/events';
import type { ConversationListResponse, ConversationMessage, ConversationResponse } from '../lib/chat/shapes.ts';
import { I18nProvider } from '../lib/i18n/context.tsx';
import { ChatClient } from './chat-client.tsx';
import { LanguageSwitch } from './language-switch.tsx';
import { ProfileDeletion } from './profile-deletion.tsx';
import { RatingControl } from './rating-control.tsx';

// The interface work of round 2 (architecture.md, Section 3.1): the two languages, the language of
// each turn, the one live region, the passage of a source, the sources sheet as a dialog, the
// conversation header with its export, the rating comment and the account deletion

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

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
  refresh.mockReset();
});

const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 0))));
const click = (element: Element | null | undefined) => act(async () => (element as HTMLElement).click());
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Call = { path: string; method: string; body: unknown };

function stubRoutes(answers: Record<string, (call: Call) => Response>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    const call = { path, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : null };
    calls.push(call);
    const answer = answers[`${call.method} ${path}`] ?? answers[path];
    if (!answer) throw new Error(`no answer for ${call.method} ${path}`);
    return answer(call);
  });
  return calls;
}

function narrowScreen(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: narrow && query.includes('max-width'), addEventListener() {}, removeEventListener() {} }));
}

const AT = '2026-10-19T10:00:00.000Z';
const source: SourceEntry = {
  citation: 1,
  chunkId: 'chunk-1',
  documentId: 'doc',
  documentVersionId: 'ver',
  title: 'Tanulmányi naptár',
  headingPath: ['Őszi félév'],
  sectionNumber: null,
  page: null,
  url: 'https://uni.test/naptar',
  validFrom: null,
  validTo: null,
  text: 'A vizsgaidőszak december 14-én kezdődik.'
};

const message = (id: string, role: ConversationMessage['role'], text: string, language: ConversationMessage['language'], sources: SourceEntry[] | null): ConversationMessage => ({
  id,
  role,
  text,
  language,
  branch: role === 'user' ? null : 'document',
  citedSources: sources,
  createdAt: AT,
  rating: null,
  comment: null,
  stub: false,
  notice: false
});

const list: ConversationListResponse = { conversations: [{ id: 'c1', title: 'Vizsgaidőszak', updatedAt: AT, messageCount: 4 }] };
const conversation: ConversationResponse = {
  id: 'c1',
  title: 'Vizsgaidőszak',
  messages: [
    message('q1', 'user', 'Mikor kezdődik a vizsgaidőszak?', 'hu', null),
    message('a1', 'assistant', 'December 14-én [1].', 'hu', [source]),
    message('q2', 'user', 'When does it end?', null, null),
    message('a2', 'assistant', 'On 30 January [1].', 'en', [source])
  ]
};

async function openConversation(locale: 'hu' | 'en' = 'en') {
  stubRoutes({ '/api/conversations': () => json(list), '/api/conversations/c1': () => json(conversation) });
  const container = await mount(
    <I18nProvider locale={locale}>
      <ChatClient csrf="token" />
    </I18nProvider>
  );
  await settle();
  await click(container.querySelector('.conversation-list button.open'));
  await settle();
  return container;
}

describe('chat page, round 2', () => {
  it('sets the language of every question and answer, stored or read from the text', async () => {
    narrowScreen(false);
    const container = await openConversation();
    const questions = Array.from(container.querySelectorAll('p.question')).map(element => element.getAttribute('lang'));
    const answers = Array.from(container.querySelectorAll('.answer')).map(element => element.getAttribute('lang'));
    expect(questions).toEqual(['hu', 'en']);
    expect(answers).toEqual(['hu', 'en']);
  });

  it('has one live region for the answer outside the list, one status for a copy, and none on the list itself', async () => {
    narrowScreen(false);
    const container = await openConversation();
    expect(container.querySelector('.messages')?.hasAttribute('aria-live')).toBe(false);
    const regions = Array.from(container.querySelectorAll('[aria-live]'));
    expect(regions).toHaveLength(2);
    expect(regions.filter(region => region.getAttribute('role') === 'status')).toHaveLength(1);
    // A loaded conversation is not read out, and nothing has been copied
    expect(regions.map(region => region.textContent)).toEqual(['', '']);
  });

  it('shows the passage of a source on demand and links to the page at the passage', async () => {
    narrowScreen(false);
    const container = await openConversation();
    const card = container.querySelector('#sources-panel .source-card')!;
    const toggle = card.querySelector<HTMLButtonElement>('button.source-action')!;
    const passage = card.querySelector('blockquote.source-text')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(passage.hasAttribute('hidden')).toBe(true);
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(passage.hasAttribute('hidden')).toBe(false);
    expect(passage.textContent).toBe(source.text);
    // A scrolling passage can be reached and scrolled with the keyboard
    expect(passage.getAttribute('tabindex')).toBe('0');
    expect(card.querySelector<HTMLAnchorElement>('a.source-action')!.href).toContain('#:~:text=A%20vizsgaid');
  });

  it('gives an open conversation a header with its title and the export', async () => {
    narrowScreen(false);
    const container = await openConversation();
    expect(container.querySelector('.chat-header .chat-title')?.textContent).toBe('Vizsgaidőszak');
    const exportButton = container.querySelector<HTMLButtonElement>('.chat-header .export-menu > button')!;
    // The visible text is the accessible name: no aria-label hides it
    expect(exportButton.hasAttribute('aria-label')).toBe(false);
    expect(exportButton.textContent).toBe('Export');
    expect(container.querySelector('.chat-header .export-options')?.hasAttribute('hidden')).toBe(true);
    await click(exportButton);
    expect(exportButton.getAttribute('aria-expanded')).toBe('true');
    expect(Array.from(container.querySelectorAll('.chat-header .export-options button')).map(button => button.textContent)).toEqual(['Markdown (.md)', 'JSON (.json)']);
    // The list offers the export of every conversation
    expect(container.querySelector('.conversation-panel .export-menu > button')?.textContent).toBe('Export all');
  });

  it('opens the sources as a modal dialog on a narrow screen, and Escape closes it', async () => {
    narrowScreen(true);
    const container = await openConversation();
    const panel = container.querySelector('#sources-panel')!;
    // A side column while it is not modal, a dialog while it is (a section carries both roles)
    expect(panel.tagName).toBe('SECTION');
    expect(panel.getAttribute('role')).toBe('complementary');
    await click(container.querySelectorAll('button.sources-toggle')[0]);
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(panel.getAttribute('role')).toBe('complementary');
  });

  it('speaks Hungarian when the page is Hungarian', async () => {
    narrowScreen(false);
    const container = await openConversation('hu');
    expect(Array.from(container.querySelectorAll('button.sources-toggle')).map(button => button.textContent)).toEqual(['Források', 'Források']);
    expect(container.querySelector('.new-conversation')?.textContent).toBe('Új beszélgetés');
    expect(container.querySelector('textarea')?.getAttribute('placeholder')).toBe('Írd be a kérdésed…');
  });
});

describe('rating comment', () => {
  it('offers a comment after a rating and posts it with the rating', async () => {
    const calls = stubRoutes({ 'POST /api/feedback': call => json({ ...(call.body as object), comment: 'Too short.' }) });
    const container = await mount(<RatingControl messageId="m1" rating={3} csrf="token" onRated={() => {}} />);
    await click(container.querySelector('button.rating-comment-toggle'));
    const field = container.querySelector('textarea')!;
    expect(field.getAttribute('maxlength')).toBe('1000');
    expect(container.querySelector(`label[for="${field.id}"]`)?.textContent).toBe('Comment (optional)');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(field, 'Too short.');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector('form')!.requestSubmit());
    await settle();
    expect(calls).toEqual([{ path: '/api/feedback', method: 'POST', body: { messageId: 'm1', rating: 3, comment: 'Too short.' } }]);
    expect(container.querySelector('[role=status]')?.textContent).toBe('Comment saved.');
    expect(container.querySelector('button.rating-comment-toggle')?.textContent).toBe('Edit the comment');
  });

  it('fills the box with the stored comment, and sends nothing when it is saved unchanged', async () => {
    const calls = stubRoutes({ 'POST /api/feedback': call => json({ ...(call.body as object) }) });
    const container = await mount(<RatingControl messageId="m1" rating={4} comment="Kept." csrf="token" onRated={() => {}} />);
    expect(container.querySelector('button.rating-comment-toggle')?.textContent).toBe('Edit the comment');
    await click(container.querySelector('button.rating-comment-toggle'));
    await settle();
    expect(container.querySelector('textarea')!.value).toBe('Kept.');
    await act(async () => container.querySelector('form')!.requestSubmit());
    await settle();
    expect(calls).toEqual([]);
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('offers no comment before a rating, and goes away when the route refuses an error notice', async () => {
    stubRoutes({ 'POST /api/feedback': () => json({ title: 'Not rateable', status: 409 }, 409) });
    const refused = vi.fn();
    const container = await mount(<RatingControl messageId="m1" rating={null} csrf="token" onRated={() => {}} onRefused={refused} />);
    expect(container.querySelector('button.rating-comment-toggle')).toBeNull();
    await click(container.querySelector('button.star'));
    await settle();
    expect(refused).toHaveBeenCalledOnce();
  });
});

describe('language switch', () => {
  it('stores the choice in a cookie and renders the page again', async () => {
    const container = await mount(
      <I18nProvider locale="en">
        <LanguageSwitch />
      </I18nProvider>
    );
    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.map(button => [button.textContent, button.getAttribute('lang'), button.getAttribute('aria-pressed')])).toEqual([
      ['Magyar', 'hu', 'false'],
      ['English', 'en', 'true']
    ]);
    await click(buttons[0]);
    expect(document.cookie).toContain('rag_lang=hu');
    expect(document.documentElement.lang).toBe('hu');
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('account deletion', () => {
  it('asks for the password, deletes the account and goes to the login page', async () => {
    const calls = stubRoutes({ 'DELETE /api/account': () => new Response(null, { status: 204 }) });
    const navigate = vi.fn();
    const container = await mount(<ProfileDeletion csrf="token" navigate={navigate} />);
    await click(container.querySelector('button.button-danger'));
    const field = container.querySelector<HTMLInputElement>('input[type=password]')!;
    expect(container.querySelector(`label[for="${field.id}"]`)?.textContent).toBe('Your password, to confirm');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(field, 'secret password');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector('form')!.requestSubmit());
    await settle();
    expect(calls).toEqual([{ path: '/api/account', method: 'DELETE', body: { password: 'secret password' } }]);
    expect(navigate).toHaveBeenCalledWith('/login?deleted=1');
  });

  it('says so when the password is wrong', async () => {
    stubRoutes({ 'DELETE /api/account': () => json({ title: 'Password not accepted', status: 403 }, 403) });
    const navigate = vi.fn();
    const container = await mount(
      <I18nProvider locale="hu">
        <ProfileDeletion csrf="token" navigate={navigate} />
      </I18nProvider>
    );
    await click(container.querySelector('button.button-danger'));
    const field = container.querySelector<HTMLInputElement>('input[type=password]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(field, 'wrong');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector('form')!.requestSubmit());
    await settle();
    expect(navigate).not.toHaveBeenCalled();
    expect(container.querySelector('[role=alert]')?.textContent).toBe('A jelszó nem megfelelő. A fiókot nem töröltük.');
  });
});
