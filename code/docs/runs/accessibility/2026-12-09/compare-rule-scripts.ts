import { readFileSync, writeFileSync } from 'node:fs';
import { axe, launch, newContext, url, LOCALES } from '../../../../apps/web/e2e/support.ts';

// How page-rules.js, the rule script used on the signed-in pages, compares with axe-core:
//   E2E_BASE_URL=<address> node compare-rule-scripts.ts
// 1. Both run on the signed-out pages as they are served (axe-core reports no violation there).
// 2. Both run on the sign-in page after eight faults were written into it in the browser, one per
//    rule; the page on the server is not changed.
// Writes rule-script-comparison.json beside this file.

const here = new URL('.', import.meta.url);
const pageRules = readFileSync(new URL('page-rules.js', here), 'utf8');
const PAGES = ['/login', '/login?error=credentials', '/register', '/developers', '/no-such-page'];

const FAULTS: Array<{ rule: string; html: string }> = [
  { rule: 'image-alt', html: '<img src="/icon.svg" width="20" height="20">' },
  { rule: 'button-name', html: '<button type="button"></button>' },
  { rule: 'link-name', html: '<a href="/login"></a>' },
  { rule: 'label', html: '<input type="text">' },
  { rule: 'color-contrast', html: '<p style="color:#9a9a9a;background:#ffffff">Grey text on white, about 2.8 to 1</p>' },
  { rule: 'duplicate-id-aria', html: '<span id="twice">One</span><span id="twice">Two</span><div role="group" aria-labelledby="twice">Group</div>' },
  { rule: 'heading-order', html: '<h5>A heading two levels too deep</h5>' },
  { rule: 'tabindex', html: '<div tabindex="5">Positive tabindex</div>' }
];

const own = (text: string) => {
  const lines = text.split('\n');
  return { summary: lines.slice(0, 3), findings: lines.slice(3) };
};

const browser = await launch();
const clean = [];
let faulty;
try {
  for (const locale of LOCALES) {
    for (const width of [360, 1440]) {
      const context = await newContext(browser, { locale, width, height: width === 360 ? 740 : 900 });
      const page = await context.newPage();
      for (const path of PAGES) {
        await page.goto(url(path));
        const byAxe = await axe(page);
        const byScript = own(await page.evaluate<string>(pageRules));
        clean.push({ page: path, locale, width, axeViolations: byAxe.violations.map(rule => rule.id), pageRules: byScript });
      }
      await context.close();
    }
  }
  const context = await newContext(browser, { locale: 'en', width: 1440, height: 900 });
  const page = await context.newPage();
  await page.goto(url('/login'));
  await page.evaluate(html => document.querySelector('main')!.insertAdjacentHTML('beforeend', html), FAULTS.map(fault => fault.html).join(''));
  const byAxe = await axe(page);
  const byScript = own(await page.evaluate<string>(pageRules));
  faulty = {
    written: FAULTS.map(fault => fault.rule),
    axe: byAxe.violations.map(rule => ({ id: rule.id, nodes: rule.nodes })),
    pageRules: byScript,
    foundByAxe: FAULTS.map(fault => fault.rule).filter(rule => byAxe.violations.some(found => found.id === rule)),
    // The script names duplicate-id where axe-core names duplicate-id-aria
    foundByPageRules: FAULTS.map(fault => fault.rule).filter(rule => byScript.findings.some(line => line.startsWith(`${rule.replace('-aria', '')} @`)))
  };
  await context.close();
} finally {
  await browser.close();
}

writeFileSync(new URL('rule-script-comparison.json', here), `${JSON.stringify({ takenAt: new Date().toISOString(), clean, faulty }, null, 2)}\n`);
console.log(`clean page states: ${clean.length}; with an axe violation: ${clean.filter(entry => entry.axeViolations.length > 0).length}; with a finding of page-rules.js: ${clean.filter(entry => entry.pageRules.findings.length > 0).length}`);
for (const entry of clean) if (entry.pageRules.findings.length > 0) console.log(entry.page, entry.locale, entry.width, entry.pageRules.findings.join(' | '));
console.log(`faults written: ${faulty.written.join(', ')}`);
console.log(`found by axe-core: ${faulty.foundByAxe.join(', ')} (all violations: ${faulty.axe.map(rule => rule.id).join(', ')})`);
console.log(`found by page-rules.js: ${faulty.foundByPageRules.join(', ')}`);
console.log(faulty.pageRules.summary.join('\n'));
console.log(faulty.pageRules.findings.join('\n'));
