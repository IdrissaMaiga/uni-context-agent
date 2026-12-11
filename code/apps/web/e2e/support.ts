import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

// Shared parts of the browser end-to-end tests (e2e/README.md). The tests drive the Chrome that is
// installed on the machine through playwright-core, which downloads no browser, against the base
// address of E2E_BASE_URL. They are run by `pnpm --filter @rag/web e2e` and are not part of
// `pnpm test`. The signed-in tests need E2E_EMAIL and E2E_PASSWORD of an account of that
// installation and are skipped without them; nothing in the repository holds a credential.

export const BASE_URL = (process.env.E2E_BASE_URL ?? '').replace(/\/+$/u, '');
if (!BASE_URL) throw new Error('E2E_BASE_URL is not set: give the base address of the installation under test, for example http://localhost:3000');

export const CREDENTIALS = process.env.E2E_EMAIL && process.env.E2E_PASSWORD ? { email: process.env.E2E_EMAIL, password: process.env.E2E_PASSWORD } : null;

// E2E_MANUAL_SIGN_IN=1: the browser window opens at the sign-in form and the account holder signs in
// there by hand, so the tests never receive the password
export const MANUAL_SIGN_IN = process.env.E2E_MANUAL_SIGN_IN === '1';
export const SIGNED_IN_AVAILABLE = CREDENTIALS !== null || MANUAL_SIGN_IN;

export type Locale = 'hu' | 'en';
export const LOCALES: readonly Locale[] = ['hu', 'en'];
// From a 360-pixel phone to a desktop (NFR8)
export const WIDTHS = [360, 768, 1024, 1440, 1920] as const;
export const LOCALE_COOKIE = 'rag_lang';

export function launch(): Promise<Browser> {
  return chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'chrome', headless: process.env.E2E_HEADED !== '1' && !MANUAL_SIGN_IN });
}

export interface ContextOptions {
  locale?: Locale;
  width?: number;
  height?: number;
}

// A fresh browser profile with the interface language chosen by the cookie the language switch writes
export async function newContext(browser: Browser, options: ContextOptions = {}): Promise<BrowserContext> {
  const locale = options.locale ?? 'en';
  const context = await browser.newContext({ viewport: { width: options.width ?? 1440, height: options.height ?? 900 }, locale: locale === 'hu' ? 'hu-HU' : 'en-GB' });
  await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: BASE_URL }]);
  return context;
}

export const url = (path: string) => `${BASE_URL}${path}`;

// Pixels by which the page is wider than its viewport; 0 when nothing scrolls sideways
export function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

export interface FocusStop {
  tag: string;
  name: string;
  // The focus is shown: an outline, or a shadow or border that the unfocused control does not have
  shown: boolean;
}

// Presses Tab `count` times from the top of the page and reports where the focus went each time
export async function tabStops(page: Page, count: number): Promise<FocusStop[]> {
  const stops: FocusStop[] = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    stops.push(
      await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element || element === document.body) return { tag: 'body', name: '', shown: false };
        const style = getComputedStyle(element);
        const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
        const name = (element.getAttribute('aria-label') ?? (element as HTMLInputElement).labels?.[0]?.textContent ?? element.textContent ?? '').replace(/\s+/gu, ' ').trim();
        return { tag: element.tagName.toLowerCase(), name, shown: outline || style.boxShadow !== 'none' };
      })
    );
  }
  return stops;
}

const require = createRequire(import.meta.url);
let axeSource: string | undefined;

export interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: string[];
}

export interface AxeResult {
  violations: AxeViolation[];
  passes: number;
  incomplete: Array<{ id: string; nodes: number }>;
}

// The tags of the rule check: WCAG 2.0 and 2.1 at levels A and AA, and axe-core's best practices
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] as const;

// Runs axe-core in the page. The source is evaluated through the debugging protocol, so the content
// security policy of the page stays in force and is not switched off for the check.
export async function axe(page: Page): Promise<AxeResult> {
  axeSource ??= readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(axeSource);
  return page.evaluate(async tags => {
    const engine = (window as unknown as { axe: { run(context: Document, options: object): Promise<{ violations: RawRule[]; passes: RawRule[]; incomplete: RawRule[] }> } }).axe;
    interface RawRule {
      id: string;
      impact: string | null;
      help: string;
      nodes: Array<{ target: unknown[] }>;
    }
    const result = await engine.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete', 'passes'] });
    return {
      violations: result.violations.map(rule => ({ id: rule.id, impact: rule.impact, help: rule.help, nodes: rule.nodes.map(node => node.target.join(' ')) })),
      passes: result.passes.length,
      incomplete: result.incomplete.map(rule => ({ id: rule.id, nodes: rule.nodes.length }))
    };
  }, [...AXE_TAGS]);
}

export const violationText = (violations: readonly AxeViolation[]) => violations.map(rule => `${rule.id} (${rule.impact ?? 'no impact'}): ${rule.nodes.join(', ')}`).join('; ');

// Signs in through the form with the account of E2E_EMAIL and E2E_PASSWORD and waits for the chat;
// with E2E_MANUAL_SIGN_IN it waits, up to ten minutes, for the account holder to sign in by hand
export async function signIn(page: Page): Promise<void> {
  if (MANUAL_SIGN_IN) {
    await page.goto(url('/login'));
    await page.waitForURL(address => new URL(address).pathname === '/chat', { timeout: 600_000 });
    return;
  }
  if (!CREDENTIALS) throw new Error('signIn needs E2E_EMAIL and E2E_PASSWORD, or E2E_MANUAL_SIGN_IN=1');
  await page.goto(url('/login'));
  await page.locator('input[name="email"]').fill(CREDENTIALS.email);
  await page.locator('input[name="password"]').fill(CREDENTIALS.password);
  await Promise.all([page.waitForURL(address => new URL(address).pathname !== '/login', { timeout: 30_000 }), page.locator('form button[type="submit"]').click()]);
}

export const QUESTION_BOX = 'textarea[name="question"]';

// Asks a question in the open conversation and waits until its answer is complete: the send button
// is the stop button while the answer streams
export async function ask(page: Page, question: string): Promise<void> {
  const turns = await page.locator('.messages .answer-card').count();
  await page.locator(QUESTION_BOX).fill(question);
  await page.locator(QUESTION_BOX).press('Enter');
  await page.locator('.messages .answer-card').nth(turns).waitFor({ timeout: 30_000 });
  await page.locator('.send-button.stop-button').waitFor({ state: 'detached', timeout: 120_000 });
}
