import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Page } from 'playwright-core';
import { axe, horizontalOverflow, launch, newContext, signIn, tabStops, url, AXE_TAGS, BASE_URL, CREDENTIALS, LOCALES, WIDTHS, type AxeViolation, type FocusStop, type Locale } from './support.ts';

// The accessibility rule check of NFR8 as a record:
//   pnpm --filter @rag/web e2e:rules <report.json>
// It opens every page state in both interface languages at the five widths, runs axe-core with the
// tags of WCAG 2.0 and 2.1 at levels A and AA and its best practices, measures whether the page
// scrolls sideways, and walks each page with the Tab key at the desktop width. Without E2E_EMAIL
// and E2E_PASSWORD only the signed-out pages are checked, and the report says so. With them the
// chat (empty, and the newest conversation of the account with its sources) and the profile page
// are checked as well; the script signs in and reads, and it asks, stores and deletes nothing.

const out = process.argv[2];
if (!out) throw new Error('usage: rule-check <report.json>');

const SIGNED_OUT = ['/login', '/login?error=credentials', '/login?error=expired', '/login?error=limited', '/login?deleted=1', '/register', '/developers', '/no-such-page'];

interface StateResult {
  state: string;
  locale: Locale;
  width: number;
  title: string;
  overflowPx: number;
  rulesPassed: number;
  incomplete: Array<{ id: string; nodes: number }>;
  violations: AxeViolation[];
}

const height = (width: number) => (width < 768 ? 740 : width < 1200 ? 1024 : 900);
const states: StateResult[] = [];
const keyboard: Array<{ state: string; locale: Locale; width: number; stops: FocusStop[] }> = [];

async function check(page: Page, state: string, locale: Locale, width: number): Promise<void> {
  const result = await axe(page);
  states.push({ state, locale, width, title: await page.title(), overflowPx: await horizontalOverflow(page), rulesPassed: result.passes, incomplete: result.incomplete, violations: result.violations });
}

// Tab from the top of the page until the focus leaves it or a stop repeats
async function walk(page: Page, state: string, locale: Locale, width: number, limit = 60): Promise<void> {
  const stops: FocusStop[] = [];
  for (let i = 0; i < limit; i++) {
    const [stop] = await tabStops(page, 1);
    if (!stop || stop.tag === 'body' || (stops.length > 1 && stop.tag === stops[0]!.tag && stop.name === stops[0]!.name)) break;
    stops.push(stop);
  }
  keyboard.push({ state, locale, width, stops });
}

const browser = await launch();
const version = browser.version();
try {
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      const context = await newContext(browser, { locale, width, height: height(width) });
      const page = await context.newPage();
      for (const state of SIGNED_OUT) {
        await page.goto(url(state));
        await check(page, state, locale, width);
        if (width === 1440 && !state.includes('?')) {
          await page.goto(url(state));
          await walk(page, state, locale, width);
        }
      }
      await context.close();
    }
  }

  if (CREDENTIALS) {
    for (const locale of LOCALES) {
      const context = await newContext(browser, { locale, width: 1440, height: 900 });
      const page = await context.newPage();
      await signIn(page);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: height(width) });
        await page.goto(url('/chat'));
        await page.locator('textarea[name="question"]').waitFor();
        await check(page, '/chat (empty conversation)', locale, width);
        const newest = page.locator('.conversation-list li button.open').first();
        if ((await newest.count()) > 0) {
          await newest.click({ force: true });
          await page.locator('.messages .answer').first().waitFor({ timeout: 30_000 });
          const toggle = page.locator('.messages .sources-toggle').first();
          if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
          await check(page, '/chat (conversation with its sources)', locale, width);
          if (width < 1200) await page.keyboard.press('Escape');
        }
        if (width < 900) {
          await page.locator('.app-topbar button[aria-controls="app-sidebar"]').click();
          await check(page, '/chat (menu open)', locale, width);
          await page.keyboard.press('Escape');
        }
        await page.goto(url('/profile'));
        await check(page, '/profile', locale, width);
        if (width === 1440) {
          await page.goto(url('/profile'));
          await walk(page, '/profile', locale, width, 80);
        }
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}

const violations = states.flatMap(state => state.violations.map(rule => ({ state: state.state, locale: state.locale, width: state.width, ...rule })));
const report = {
  takenAt: new Date().toISOString(),
  baseUrl: BASE_URL,
  browser: `Chrome ${version}`,
  axeTags: AXE_TAGS,
  signedIn: CREDENTIALS !== null,
  widths: WIDTHS,
  locales: LOCALES,
  summary: {
    pageStates: states.length,
    statesWithViolations: states.filter(state => state.violations.length > 0).length,
    violations: violations.length,
    statesScrollingSideways: states.filter(state => state.overflowPx > 0).length,
    stopsWithoutShownFocus: keyboard.reduce((sum, entry) => sum + entry.stops.filter(stop => !stop.shown).length, 0)
  },
  violations,
  states,
  keyboard
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report.summary));
for (const rule of violations) console.log(`${rule.state} ${rule.locale} ${rule.width}: ${rule.id} (${rule.impact ?? 'no impact'}) ${rule.nodes.join(', ')}`);
