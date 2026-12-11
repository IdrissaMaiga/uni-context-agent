import { describe, expect, it } from 'vitest';
import { REFUSAL_SENTENCE } from '@rag/generation';
import { NeptunLinkExpiredError, SIMULATOR_ACCOUNTS, SIMULATOR_PASSWORD } from '@rag/neptun';
import { handleGetConversation } from '../chat/conversation-handlers.ts';
import { PERSONAL_PLACEHOLDER } from '../chat/persistence.ts';
import type { ConversationResponse } from '../chat/shapes.ts';
import { deleteContext, deleteNeptunLink, getContext, getModules, postNeptunLink, postNeptunRefresh } from '../profile/handlers.ts';
import type { ContextView, LinkResultView, ModulesView } from '../profile/views.ts';
import { ask, createHarness, MINUTE, PROGRAMME, WEDNESDAY, type Browser, type Harness } from './harness.ts';

// The profile across the routes, the chat and the logout (architecture.md, Sections 8.2 and 8.5,
// listed in Section 10.5): the snapshot from the simulator at the link, the refresh of a stale fact,
// forgetting, unlinking and the end of the link at logout, through the handlers of the profile
// routes, the chat endpoint and the sequence of the logout route, with the real session service.

const CREDIT_QUESTION = 'Hány kreditem van eddig?';
const EXAM_QUESTION = 'Mikor kezdődik a vizsgaidőszak?';
const FACT_KEYS = ['currentTerm', 'registeredSubjects', 'classesThisWeek', 'upcomingExams', 'completedCredits'];

async function link(harness: Harness, browser: Browser, scopes?: string[]): Promise<LinkResultView> {
  const response = await postNeptunLink(
    browser.request('POST', '/api/profile/modules/neptun/link', { body: { neptunCode: SIMULATOR_ACCOUNTS.plain, password: SIMULATOR_PASSWORD, ...(scopes && { scopes }) } }),
    harness.profileDeps
  );
  expect(response.status).toBe(200);
  return (await response.json()) as LinkResultView;
}

async function context(harness: Harness, browser: Browser): Promise<ContextView> {
  const response = await getContext(browser.request('GET', '/api/profile/context'), harness.profileDeps);
  expect(response.status).toBe(200);
  return (await response.json()) as ContextView;
}

async function neptunModule(harness: Harness, browser: Browser) {
  const response = await getModules(browser.request('GET', '/api/profile/modules'), harness.profileDeps);
  expect(response.status).toBe(200);
  return ((await response.json()) as ModulesView).modules.find(module => module.id === 'neptun')!;
}

// The student keeps using the assistant: the session rotates and the Neptun token is renewed
// before it expires, as every request of the chat does through the link store
async function keepUsing(harness: Harness, browser: Browser, minutes: number): Promise<void> {
  for (let elapsed = 0; elapsed < minutes; elapsed += 14) {
    harness.clock.advance(Math.min(14, minutes - elapsed) * MINUTE);
    await browser.refresh();
    expect(await harness.links.fresh(browser.sid, harness.port)).not.toBeNull();
  }
}

describe('the profile: snapshot, refresh, forgetting, unlinking and logout (Sections 8.2 and 8.5)', () => {
  it('takes the snapshot from the simulator at the link, shows it with source and time, and gives the chat the tools and the term', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    const linked = await link(harness, browser);
    expect(linked.status).toBe('linked');
    if (linked.status !== 'linked') return;
    expect(linked.facts.map(fact => fact.key)).toEqual(FACT_KEYS);
    expect(harness.links.get(browser.sid)?.neptunCode).toBe(SIMULATOR_ACCOUNTS.plain);

    const view = await context(harness, browser);
    expect(view.facts.map(fact => [fact.key, fact.source, fact.fetchedAt, fact.fresh])).toEqual(FACT_KEYS.map(key => [key, 'neptun', WEDNESDAY.toISOString(), true]));
    expect(view.facts.find(fact => fact.key === 'currentTerm')?.value).toBe('2026/27/1');
    expect(view.facts.find(fact => fact.key === 'completedCredits')?.value).toBe(42);
    // Nothing of the snapshot carries a secret
    expect(JSON.stringify(view)).not.toContain(SIMULATOR_PASSWORD);
    expect(JSON.stringify(view)).not.toContain(harness.links.get(browser.sid)!.token);
    expect((await neptunModule(harness, browser)).link).toMatchObject({ status: 'active', live: true, scopes: ['programme', 'subjects', 'timetable', 'exams', 'grades', 'messages'] });

    // The chat of the same session: the six tools attached and the profile block with the term (Sections 7.2 and 7.4)
    const exchange = await ask(harness, browser, CREDIT_QUESTION);
    expect(harness.calls[0]!.toolNames).toHaveLength(6);
    expect(harness.calls[0]!.system).toContain(`programme: ${PROGRAMME}; current term: 2026/27/1`);
    expect(exchange.done).toMatchObject({ branch: 'personal', neptun: true });
    // Nothing of the profile context was written beside the stored stub
    expect(JSON.stringify(await harness.conversations.store.messages(exchange.conversationId))).not.toContain('2026/27/1');
  });

  it('refreshes the stale facts in the background of a chat request, and every fact on request', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    await link(harness, browser);
    await keepUsing(harness, browser, 70);

    // After 70 minutes the term (one hour) and the classes (15 minutes) are older than their time to live
    const stale = await context(harness, browser);
    expect(stale.facts.map(fact => [fact.key, fact.fresh])).toEqual(FACT_KEYS.map(key => [key, false]));
    expect(stale.facts.every(fact => fact.fetchedAt === WEDNESDAY.toISOString())).toBe(true);

    // A document question with personalisation on: the profile block needs the term, so it is read again
    const at = harness.clock.now().toISOString();
    const exchange = await ask(harness, browser, EXAM_QUESTION);
    expect(exchange.done?.branch).toBe('document');
    expect(harness.calls[0]!.system).toContain('current term: 2026/27/1');
    const partly = await context(harness, browser);
    expect(partly.facts.find(fact => fact.key === 'currentTerm')).toMatchObject({ fetchedAt: at, fresh: true });
    // The request also refreshed the other stale facts, in the background of the answer
    expect(partly.facts.map(fact => [fact.key, fact.fetchedAt, fact.fresh])).toEqual(FACT_KEYS.map(key => [key, at, true]));

    harness.clock.advance(MINUTE);
    const refreshed = await postNeptunRefresh(browser.request('POST', '/api/profile/modules/neptun/refresh'), harness.profileDeps);
    expect(refreshed.status).toBe(200);
    const all = (await refreshed.json()) as ContextView;
    expect(all.facts.map(fact => [fact.key, fact.fetchedAt, fact.fresh])).toEqual(FACT_KEYS.map(key => [key, harness.clock.now().toISOString(), true]));
    expect([...harness.moduleLinks.rows.values()][0]?.lastRefreshedAt).toEqual(harness.clock.now());
  });

  it('forgets the facts on request while the link and the tools stay, and reads a fact again only when needed', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    await link(harness, browser);
    const forgotten = await deleteContext(browser.request('DELETE', '/api/profile/context'), harness.profileDeps);
    expect(forgotten.status).toBe(204);
    expect((await context(harness, browser)).facts).toEqual([]);
    expect(harness.contextStore.size()).toBe(0);
    expect(harness.links.size()).toBe(1);
    expect((await neptunModule(harness, browser)).link).toMatchObject({ status: 'active', live: true });

    // The tools are still attached. The profile block does not read the forgotten term, so the
    // answer does not wait for the port (Section 8.5); the grade call of the credit question gives
    // the completed credits, nothing else
    const exchange = await ask(harness, browser, CREDIT_QUESTION);
    expect(exchange.done).toMatchObject({ branch: 'personal', neptun: true });
    expect(harness.calls[0]!.toolNames).toHaveLength(6);
    expect((await context(harness, browser)).facts.map(fact => fact.key)).toEqual(['completedCredits']);
  });

  it('unlinks: the simulator is logged out, the facts are gone, the chat has no tools and asks for the link', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    await link(harness, browser);
    const token = harness.links.get(browser.sid)!;
    expect((await ask(harness, browser, CREDIT_QUESTION)).done?.branch).toBe('personal');
    const callsBefore = harness.calls.length;

    const response = await deleteNeptunLink(browser.request('DELETE', '/api/profile/modules/neptun/link'), harness.profileDeps);
    expect(response.status).toBe(204);
    expect(harness.links.size()).toBe(0);
    expect(harness.contextStore.size()).toBe(0);
    await expect(harness.port.getProfile(token)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    expect((await context(harness, browser)).facts).toEqual([]);
    expect((await neptunModule(harness, browser)).link).toMatchObject({ status: 'unlinked', live: false });

    const exchange = await ask(harness, browser, CREDIT_QUESTION);
    expect(harness.calls).toHaveLength(callsBefore);
    expect(exchange.text.startsWith(REFUSAL_SENTENCE.hu)).toBe(true);
    expect(exchange.text).toContain('kapcsold össze a Neptun-fiókodat a profil oldalon');
    expect(exchange.done).toMatchObject({ branch: 'document', outcome: 'not_found' });
  });

  it('ends the link, the facts and the personal answer texts at logout, and a new session finds none of them', async () => {
    const harness = createHarness();
    const browser = await harness.login();
    await link(harness, browser);
    const token = harness.links.get(browser.sid)!;
    const exchange = await ask(harness, browser, CREDIT_QUESTION);
    expect(exchange.done?.branch).toBe('personal');
    expect(harness.sessionTexts.size()).toBe(1);

    expect(await browser.logout()).toBe(browser.sid);
    expect(harness.links.size()).toBe(0);
    expect(harness.contextStore.size()).toBe(0);
    expect(harness.sessionTexts.size()).toBe(0);
    // The simulator was told: the token answers no tool any more
    await expect(harness.port.getProfile(token)).rejects.toBeInstanceOf(NeptunLinkExpiredError);
    // The session is revoked: its refresh token no longer rotates
    await expect(browser.refresh()).rejects.toThrow(/invalid/u);

    // The next session of the same account sees the row of the link but holds no link and no fact, and the
    // personal answer of the earlier session as its placeholder
    const next = await harness.login();
    expect(next.sid).not.toBe(browser.sid);
    expect((await context(harness, next)).facts).toEqual([]);
    expect((await neptunModule(harness, next)).link).toMatchObject({ status: 'expired', live: false });
    const stored = await handleGetConversation(next.request('GET', `/api/conversations/${exchange.conversationId}`), exchange.conversationId, harness.conversationDeps);
    expect(stored.status).toBe(200);
    const body = (await stored.json()) as ConversationResponse;
    expect(body.messages[1]).toMatchObject({ branch: 'personal', text: PERSONAL_PLACEHOLDER.hu, stub: true });
    expect(JSON.stringify(body)).not.toContain('42 kredit');
  });
});
