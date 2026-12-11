import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Browser } from 'playwright-core';
import { axe, horizontalOverflow, launch, newContext, tabStops, url, violationText, BASE_URL } from './support.ts';

// What a visitor without an account can reach: the start page, the two forms, the public interface
// for outside AI models and its documentation. Nothing here signs in or creates an account.

const PUBLIC_PAGES = ['/login', '/register', '/developers', '/no-such-page'] as const;

describe('signed-out pages', () => {
  let browser: Browser;
  before(async () => {
    browser = await launch();
  });
  after(async () => {
    await browser.close();
  });

  it('the start page and the protected pages lead to the sign-in form', async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    for (const path of ['/', '/chat', '/profile', '/admin']) {
      await page.goto(url(path));
      assert.equal(new URL(page.url()).pathname, '/login', `${path} ends on the sign-in page`);
      assert.equal(await page.locator('h1').innerText(), 'Log in');
    }
    await context.close();
  });

  it('the interface is served in Hungarian and in English, and the switch changes it in place', async () => {
    const context = await newContext(browser, { locale: 'hu' });
    const page = await context.newPage();
    await page.goto(url('/login'));
    assert.equal(await page.locator('html').getAttribute('lang'), 'hu');
    assert.equal(await page.locator('h1').innerText(), 'Bejelentkezés');
    await page.locator('.language-switch button[lang="en"]').click();
    await page.locator('h1', { hasText: 'Log in' }).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.locator('.language-switch button[lang="en"]').getAttribute('aria-pressed'), 'true');
    // The choice is kept for the next page
    await page.goto(url('/register'));
    assert.equal(await page.locator('h1').innerText(), 'Create your account');
    await context.close();
  });

  it('the sign-in form refuses an empty form, a malformed address and a wrong password', async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    await page.goto(url('/login'));
    const email = page.locator('input[name="email"]');
    const password = page.locator('input[name="password"]');
    const submit = page.locator('form button[type="submit"]');

    await submit.click();
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.equal(await email.evaluate((input: HTMLInputElement) => input.validity.valueMissing), true);

    await email.fill('not-an-address');
    await password.fill('x');
    await submit.click();
    assert.equal(await email.evaluate((input: HTMLInputElement) => input.validity.typeMismatch), true);
    assert.equal(page.url(), url('/login'));

    // An address that cannot exist and a password made up for this test
    await email.fill('browser-test@example.invalid');
    await password.fill(`wrong-${Date.now()}`);
    await Promise.all([page.waitForURL(address => new URL(address).searchParams.has('error')), submit.click()]);
    assert.equal(new URL(page.url()).searchParams.get('error'), 'credentials');
    assert.equal(await page.locator('main [role="alert"]').innerText(), 'The e-mail address or the password is not correct.');
    await context.close();
  });

  it('the registration form names its required fields and the password length, and sends nothing while they are missing', async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    const posts: string[] = [];
    page.on('request', request => {
      if (request.method() === 'POST') posts.push(request.url());
    });
    await page.goto(url('/register'));
    const submit = page.locator('form button[type="submit"]');
    await submit.click();
    for (const name of ['email', 'password', 'name', 'programme', 'semester']) {
      assert.equal(await page.locator(`input[name="${name}"]`).evaluate((input: HTMLInputElement) => input.validity.valueMissing), true, `${name} is required`);
    }
    assert.equal(await page.locator('input[name="specialisation"]').evaluate((input: HTMLInputElement) => input.required), false);

    const password = page.locator('input[name="password"]');
    await password.fill('short');
    assert.equal(await password.evaluate((input: HTMLInputElement) => input.validity.tooShort), true);
    assert.equal(await page.locator(`#${await password.getAttribute('aria-describedby')}`).innerText(), 'At least 12 characters.');
    await page.locator('input[name="semester"]').fill('15');
    assert.equal(await page.locator('input[name="semester"]').evaluate((input: HTMLInputElement) => input.validity.rangeOverflow), true);

    // The form stays incomplete (no address, no name), so the click cannot register anyone
    await submit.click();
    assert.equal(page.url(), url('/register'));
    assert.deepEqual(posts, []);
    await context.close();
  });

  it('the public context endpoint answers a question with numbered passages and their sources', async () => {
    const response = await fetch(url(`/api/v1/context?q=${encodeURIComponent('Mikor van rektori szünet 2026 novemberében?')}`));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/u);
    assert.ok(response.headers.get('ratelimit'), 'the remaining allowance is stated');
    assert.ok(response.headers.get('x-request-id'));
    const body = (await response.json()) as {
      query: string;
      language: string;
      evidence: { sufficient: boolean; score: number; threshold: number };
      context: Array<{ n: number; text: string; source_id: string; document_id: string; title: string; cite_as: string }>;
      sources: unknown[];
      usage_note: string;
    };
    assert.equal(body.language, 'hu');
    assert.equal(typeof body.evidence.sufficient, 'boolean');
    assert.ok(body.evidence.score >= 0 && body.evidence.threshold > 0);
    assert.ok(body.context.length > 0, 'passages are returned');
    body.context.forEach((passage, index) => {
      assert.equal(passage.n, index + 1);
      assert.ok(passage.text.length > 0 && passage.title.length > 0 && passage.source_id && passage.document_id && passage.cite_as);
    });
    assert.ok(body.sources.length > 0);
    assert.ok(body.usage_note.length > 0);
  });

  it('the public context endpoint refuses a request without a question as a problem document', async () => {
    const response = await fetch(url('/api/v1/context'));
    assert.equal(response.status, 400);
    assert.match(response.headers.get('content-type') ?? '', /^application\/problem\+json/u);
    const problem = (await response.json()) as { type: string; status: number; errors: Array<{ path: string }> };
    assert.equal(problem.status, 400);
    assert.match(problem.type, /\/developers#problem-/u);
    assert.deepEqual(
      problem.errors.map(error => error.path),
      ['q']
    );
  });

  it('the documentation of the public interface is published as a page, as llms.txt and as an OpenAPI description', async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    await page.goto(url('/developers'));
    assert.equal(await page.locator('h1').count(), 1);
    for (const id of ['dev-context', 'dev-mcp', 'dev-discover', 'dev-limits']) assert.equal(await page.locator(`h2#${id}`).count(), 1, `section ${id}`);
    await context.close();

    const llms = await fetch(url('/llms.txt'));
    assert.equal(llms.status, 200);
    assert.match(llms.headers.get('content-type') ?? '', /^text\/plain/u);
    assert.match(await llms.text(), /\/api\/v1\/context/u);

    const openapi = await fetch(url('/openapi.json'));
    assert.equal(openapi.status, 200);
    const description = (await openapi.json()) as { openapi: string; paths: Record<string, unknown> };
    assert.match(description.openapi, /^3\.1\./u);
    for (const path of ['/api/v1/context', '/api/v1/sources', '/api/v1/documents', '/api/v1/tags']) assert.ok(description.paths[path], `${path} is described`);
  });

  it('an unknown address answers 404 with a page that leads back', async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    const response = await page.goto(url('/no-such-page'));
    assert.equal(response?.status(), 404);
    assert.equal(await page.locator('h1').innerText(), 'Page not found');
    assert.ok((await page.locator('main a[href]').count()) > 0);
    await context.close();
  });

  it('the sign-in page is operable by keyboard alone, in reading order, with the focus shown at every stop', async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    await page.goto(url('/login'));
    const stops = await tabStops(page, 8);
    assert.deepEqual(
      stops.map(stop => `${stop.tag}: ${stop.name}`),
      ['a: Skip to the main content', 'button: Magyar', 'button: English', 'input: E-mail', 'input: Password', 'button: Log in', 'a: Register', 'a: Public API for AI models']
    );
    assert.deepEqual(
      stops.filter(stop => !stop.shown).map(stop => stop.name),
      [],
      'every stop shows the focus'
    );
    // The skip link moves the focus to the main region
    await page.goto(url('/login'));
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'main');
    // Enter in a field sends the form: the browser stops at the empty password field
    await page.locator('input[name="email"]').focus();
    await page.keyboard.type('browser-test@example.invalid');
    await page.keyboard.press('Enter');
    assert.equal(page.url(), url('/login#main'));
    assert.equal(await page.locator('input[name="password"]').evaluate((input: HTMLInputElement) => input.validity.valueMissing), true);
    await context.close();
  });

  it('no signed-out page scrolls sideways on a 360-pixel phone, in either language', async () => {
    for (const locale of ['hu', 'en'] as const) {
      const context = await newContext(browser, { locale, width: 360, height: 740 });
      const page = await context.newPage();
      for (const path of PUBLIC_PAGES) {
        await page.goto(url(path));
        assert.equal(await horizontalOverflow(page), 0, `${path} in ${locale} at 360 pixels`);
      }
      await context.close();
    }
  });

  it('axe-core finds no WCAG 2.1 A or AA violation on a signed-out page, on a phone or on a desktop', async () => {
    const found: string[] = [];
    for (const width of [360, 1440]) {
      const context = await newContext(browser, { width, height: width === 360 ? 740 : 900 });
      const page = await context.newPage();
      for (const path of [...PUBLIC_PAGES, '/login?error=credentials']) {
        await page.goto(url(path));
        const result = await axe(page);
        if (result.violations.length > 0) found.push(`${path} at ${width}: ${violationText(result.violations)}`);
      }
      await context.close();
    }
    assert.deepEqual(found, []);
  });
});

void BASE_URL;
