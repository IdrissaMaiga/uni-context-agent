import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { ask, axe, horizontalOverflow, launch, newContext, signIn, url, violationText, QUESTION_BOX, SIGNED_IN_AVAILABLE } from './support.ts';

// The flows of a signed-in student, in one conversation that the last test but two deletes again.
// They need an account of the installation under test (E2E_EMAIL, E2E_PASSWORD) and are skipped
// without one. Each run asks three questions, so it costs three answers of the generator.

const DOCUMENT_QUESTION = 'How many consultations must the consultation log of a thesis record?';
const OUTSIDE_QUESTION = 'Which football club won the Champions League in 1999?';
const REFUSAL = /The documents available to me do not contain the answer to this question\.|contain the answer to this question\./u;

describe('signed-in flows', { skip: SIGNED_IN_AVAILABLE ? false : 'neither E2E_EMAIL and E2E_PASSWORD nor E2E_MANUAL_SIGN_IN is set' }, () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let title = '';

  before(async () => {
    browser = await launch();
    context = await newContext(browser, { locale: 'en' });
    page = await context.newPage();
    await signIn(page);
  });
  after(async () => {
    await browser?.close();
  });

  it('signing in opens the chat with an empty conversation and the question box', async () => {
    assert.equal(new URL(page.url()).pathname, '/chat');
    await page.locator(QUESTION_BOX).waitFor();
    assert.equal(await page.locator('.send-button').isDisabled(), true, 'nothing to send yet');
    assert.ok((await page.locator('.examples .example').count()) > 0, 'sample questions are offered');
  });

  it('a document question is answered with numbered citations, and a citation marks its source in the panel', async () => {
    await ask(page, DOCUMENT_QUESTION);
    const answer = page.locator('.messages .answer').last();
    assert.ok((await answer.innerText()).trim().length > 40, 'an answer is shown');
    assert.equal(await answer.getAttribute('lang'), 'en', 'the answer carries its language');
    const cite = answer.locator('button.cite').first();
    await cite.waitFor();
    assert.match((await cite.getAttribute('aria-label')) ?? '', /^Source \d+: ./u);
    await cite.click();
    const panel = page.locator('#sources-panel');
    await panel.locator('ol.sources > li').first().waitFor();
    assert.ok((await panel.locator('ol.sources > li').count()) > 0, 'the cited sources are listed');
    assert.equal(await page.locator('.messages .sources-toggle').last().getAttribute('aria-pressed'), 'true');
  });

  it('a source shows the passage the answer used and links to its document', async () => {
    const source = page.locator('#sources-panel ol.sources > li').first();
    const toggle = source.locator('button.source-action');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    const passage = page.locator(`[id="${await toggle.getAttribute('aria-controls')}"]`);
    assert.ok((await passage.innerText()).trim().length > 20, 'the passage is shown');
    const link = source.locator('a.source-title');
    assert.equal(await link.getAttribute('target'), '_blank');
    // The document itself is fetched with the session of the page, not opened in a tab
    const href = await link.getAttribute('href');
    assert.ok(href);
    const response = await context.request.get(new URL(href, url('/')).toString());
    assert.equal(response.status(), 200);
  });

  it('a question outside the sources gets the not-found answer, without a citation', async () => {
    await ask(page, OUTSIDE_QUESTION);
    const answer = page.locator('.messages .answer').last();
    assert.match(await answer.innerText(), REFUSAL);
    assert.equal(await answer.locator('button.cite').count(), 0);
  });

  it('the conversation is kept in the history, the title search finds it, and it opens again after a reload', async () => {
    const active = page.locator('.conversation-list li.active');
    await active.waitFor();
    title = (await active.locator('.title').innerText()).trim();
    assert.ok(title.length > 0);
    const search = page.locator('.conversation-search input');
    await search.fill('zzzz-no-such-title');
    await page.locator('.conversation-panel [role="status"]').waitFor();
    assert.equal(await page.locator('.conversation-list li').count(), 0);
    await search.fill(title.slice(0, 12));
    await page.locator('.conversation-list li .title', { hasText: title }).first().waitFor();
    await search.fill('');

    await page.reload();
    await page.locator('.conversation-list li .title', { hasText: title }).first().click();
    await page.locator('.messages .question').first().waitFor();
    assert.equal(await page.locator('.messages .question').count(), 2, 'both questions are shown again');
    assert.equal((await page.locator('.messages .question').first().innerText()).trim(), DOCUMENT_QUESTION);
  });

  it('by keyboard alone: the skip link reaches the main region, and Enter sends a question', async () => {
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    await page.goto(url('/chat'));
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'skip-link');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'main');
    // The conversation of this run is opened from the list by keyboard, then a question is typed and sent
    await page.locator('.conversation-list li .title', { hasText: title }).first().locator('xpath=..').focus();
    await page.keyboard.press('Enter');
    await page.locator('.messages .question').first().waitFor();
    const before = await page.locator('.messages .answer-card').count();
    await page.locator(QUESTION_BOX).focus();
    await page.keyboard.type('When does the exam period start?');
    await page.keyboard.press('Enter');
    await page.locator('.messages .answer-card').nth(before).waitFor({ timeout: 30_000 });
    await page.locator('.send-button.stop-button').waitFor({ state: 'detached', timeout: 120_000 });
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('name')), 'question', 'the focus is back in the question box');
  });

  it('on a 360-pixel phone the menu and the sources open as dialogs that Escape closes, and nothing scrolls sideways', async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    assert.equal(await horizontalOverflow(page), 0);
    const menuButton = page.locator('.app-topbar button[aria-controls="app-sidebar"]');
    await menuButton.click();
    const sidebar = page.locator('#app-sidebar');
    assert.equal(await sidebar.getAttribute('role'), 'dialog');
    assert.equal(await sidebar.getAttribute('aria-modal'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await sidebar.getAttribute('role'), 'complementary');
    assert.equal(await menuButton.getAttribute('aria-expanded'), 'false');

    await page.locator('.messages .sources-toggle').first().click();
    const panel = page.locator('#sources-panel');
    assert.equal(await panel.getAttribute('role'), 'dialog');
    assert.equal(await horizontalOverflow(page), 0);
    await page.keyboard.press('Escape');
    assert.equal(await panel.getAttribute('role'), 'complementary');
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  it('axe-core finds no WCAG 2.1 A or AA violation on the chat with its sources or on the profile page', async () => {
    const found: string[] = [];
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: width === 360 ? 740 : 900 });
      for (const path of ['/chat', '/profile']) {
        await page.goto(url(path));
        if (path === '/chat') {
          await page.locator('.conversation-list li .title', { hasText: title }).first().click({ force: width === 360 });
          await page.locator('.messages .answer').first().waitFor();
        }
        const result = await axe(page);
        if (result.violations.length > 0) found.push(`${path} at ${width}: ${violationText(result.violations)}`);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.deepEqual(found, []);
  });

  it('the conversation is deleted after the confirmation and leaves the history', async () => {
    await page.goto(url('/chat'));
    const row = page.locator('.conversation-list li', { has: page.locator('.title', { hasText: title }) }).first();
    await row.waitFor();
    const rows = await page.locator('.conversation-list li').count();
    let asked = '';
    page.once('dialog', dialog => {
      asked = dialog.message();
      void dialog.accept();
    });
    await row.locator('button.delete').click();
    await page.waitForFunction(count => document.querySelectorAll('.conversation-list li').length === count - 1, rows);
    assert.match(asked, /^Delete the conversation "/u);
  });
});
