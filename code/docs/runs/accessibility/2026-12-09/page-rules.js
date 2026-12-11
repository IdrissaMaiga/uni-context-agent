// page-rules.js: the rule script run on the signed-in pages of the deployed build on 9 December 2026,
// where axe-core could not be loaded (the pages were reached through a browser tab that was already
// signed in, and the content security policy of the site lets no outside script run). It is not
// axe-core: it is twelve named checks written for this pass, each a WCAG 2.1 level A or AA criterion
// or a best practice that axe-core also tests. The whole expression is evaluated in the page and
// returns its findings as text. Texts of the page are cut to 30 characters and conversation titles
// are not reported.
(() => {
  const out = [];
  const add = (rule, element, note) => {
    const inHistory = element && element.closest && element.closest('nav[aria-label="Conversations"], nav[aria-label="Beszélgetések"]');
    const tag = element ? element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') + (element.className && typeof element.className === 'string' ? '.' + element.className.split(' ')[0] : '') : '';
    out.push(rule + ' @ ' + tag + (inHistory ? ' (history row)' : '') + (note ? ' : ' + note : ''));
  };
  const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const hidden = e => Boolean(e.closest('[aria-hidden="true"], [hidden], [inert]'));
  const byIds = ids => (ids || '').split(/\s+/).map(id => document.getElementById(id)).filter(Boolean).map(e => e.textContent).join(' ');
  const name = e => (e.getAttribute('aria-label') || byIds(e.getAttribute('aria-labelledby')) || (e.labels && [...e.labels].map(l => l.textContent).join(' ')) || e.getAttribute('alt') || e.textContent || e.getAttribute('title') || '').trim();

  // 1. html-has-lang, document-title, meta-viewport (3.1.1, 2.4.2, 1.4.4)
  if (!document.documentElement.lang) add('html-has-lang', document.documentElement);
  if (!document.title.trim()) add('document-title', document.documentElement);
  const viewport = document.querySelector('meta[name=viewport]');
  if (viewport && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*(0|1)(\.0*)?(\D|$)/.test(viewport.content)) add('meta-viewport', viewport, viewport.content);
  // 2. image-alt, svg-img-alt (1.1.1)
  for (const e of document.querySelectorAll('img')) if (!e.hasAttribute('alt') && !hidden(e)) add('image-alt', e);
  for (const e of document.querySelectorAll('svg')) {
    if (hidden(e) || e.closest('button, a, [role=img]')) continue;
    if (e.getAttribute('role') === 'img' ? !name(e) : !e.hasAttribute('aria-hidden') && visible(e)) add('svg-img-alt', e, 'neither hidden from assistive technology nor named');
  }
  // 3. button-name, link-name (4.1.2, 2.4.4)
  for (const e of document.querySelectorAll('button, [role=button], a[href], [role=link]')) if (!hidden(e) && visible(e) && !name(e)) add(e.matches('a[href], [role=link]') ? 'link-name' : 'button-name', e);
  // 4. label (1.3.1, 4.1.2)
  for (const e of document.querySelectorAll('input:not([type=hidden]), textarea, select')) if (!hidden(e) && visible(e) && !name(e)) add('label', e, e.type || '');
  // 5. duplicate-id (4.1.1)
  const ids = {};
  for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1;
  for (const id in ids) if (ids[id] > 1) add('duplicate-id', document.getElementById(id), id + ' x' + ids[id]);
  // 6. landmark-one-main, region, landmark-unique (best practice; 1.3.1)
  const mains = document.querySelectorAll('main, [role=main]');
  if (mains.length !== 1) add('landmark-one-main', document.body, mains.length + ' main landmarks');
  const landmark = 'main, nav, header, footer, aside, form[aria-label], section[aria-label], section[aria-labelledby], [role=main], [role=navigation], [role=banner], [role=contentinfo], [role=complementary], [role=region], [role=dialog], [role=alert], [role=status], [role=search]';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const outside = new Set();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent.trim() || !parent || parent.closest('script, style, noscript, template') || hidden(parent) || !visible(parent)) continue;
    if (!parent.closest(landmark) && !parent.closest('a[href^="#"]')) outside.add(parent);
  }
  for (const e of outside) add('region', e, 'text outside every landmark');
  const seen = {};
  for (const e of document.querySelectorAll('nav, aside, [role=navigation], [role=complementary], [role=region], [role=dialog]')) {
    if (hidden(e) || !visible(e)) continue;
    const key = (e.getAttribute('role') || e.tagName.toLowerCase()) + '|' + (e.getAttribute('aria-label') || byIds(e.getAttribute('aria-labelledby'))).trim();
    seen[key] = (seen[key] || 0) + 1;
    if (seen[key] === 2) add('landmark-unique', e, key);
  }
  for (const e of document.querySelectorAll('[role=dialog], dialog')) if (visible(e) && !hidden(e) && !(e.getAttribute('aria-label') || byIds(e.getAttribute('aria-labelledby'))).trim()) add('aria-dialog-name', e);
  // 7. heading-order, page-has-heading-one (best practice; 1.3.1)
  const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(e => !hidden(e) && (visible(e) || e.className.includes('hidden') || e.className.includes('sr')));
  let last = 0;
  for (const e of headings) {
    const level = Number(e.tagName[1]);
    if (last && level > last + 1) add('heading-order', e, 'h' + last + ' to h' + level);
    last = level;
  }
  if (!headings.some(e => e.tagName === 'H1')) add('page-has-heading-one', document.body);
  // 8. aria: valid references and roles, no focusable element hidden from assistive technology (4.1.2)
  for (const e of document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls]')) {
    for (const attribute of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
      const value = e.getAttribute(attribute);
      if (value && visible(e) && value.split(/\s+/).some(id => !document.getElementById(id)) && !(attribute === 'aria-controls' && e.getAttribute('aria-expanded') === 'false')) add('aria-valid-attr-value', e, attribute + ' names a missing id');
    }
  }
  for (const e of document.querySelectorAll('[aria-hidden="true"] a[href], [aria-hidden="true"] button, [aria-hidden="true"] input, [aria-hidden="true"] [tabindex]')) if (e.tabIndex >= 0 && !e.disabled && visible(e)) add('aria-hidden-focus', e);
  for (const e of document.querySelectorAll('[tabindex]')) if (e.tabIndex > 0) add('tabindex', e, 'positive tabindex');
  // 9. list structure (1.3.1)
  for (const e of document.querySelectorAll('li')) if (!e.parentElement.matches('ul, ol, menu, [role=list]')) add('listitem', e);
  // 10. scrollable-region-focusable (2.1.1)
  for (const e of document.querySelectorAll('main *, aside *, section *')) {
    if (!visible(e) || hidden(e)) continue;
    const style = getComputedStyle(e);
    if (!/(auto|scroll)/.test(style.overflowY + style.overflowX) || (e.scrollHeight <= e.clientHeight + 4 && e.scrollWidth <= e.clientWidth + 4)) continue;
    if (e.tabIndex < 0 && !e.querySelector('a[href], button:not([disabled]), input, textarea, select, [tabindex="0"]')) add('scrollable-region-focusable', e);
  }
  // 11. valid-lang on the turns of the chat (3.1.2)
  for (const e of document.querySelectorAll('[lang]')) if (!/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(e.getAttribute('lang'))) add('valid-lang', e, e.getAttribute('lang'));
  // 12. color-contrast (1.4.3): 4.5 to 1, or 3 to 1 for text of at least 24 px or 18.66 px bold
  const parse = value => {
    const m = /rgba?\(([^)]+)\)/.exec(value);
    if (!m) return null;
    const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const luminance = c => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const backgroundOf = e => {
    const layers = [];
    let unknown = false;
    for (let at = e; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.backgroundImage !== 'none') unknown = true;
      const colour = parse(style.backgroundColor);
      if (colour && colour.a > 0) { layers.push(colour); if (colour.a === 1) break; }
    }
    let result = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) result = over(layers[i], result);
    return { colour: result, unknown };
  };
  let checked = 0;
  let unknownBackground = 0;
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const done = new Set();
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const e = node.parentElement;
    if (!node.textContent.trim() || !e || done.has(e) || e.closest('script, style, noscript, template') || hidden(e) || !visible(e)) continue;
    done.add(e);
    const style = getComputedStyle(e);
    if (Number(style.opacity) === 0 || e.closest('button:disabled, [aria-disabled=true]')) continue;
    const rect = e.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)') continue;
    const background = backgroundOf(e);
    if (background.unknown) { unknownBackground++; continue; }
    const foreground = parse(style.color);
    if (!foreground) continue;
    const colour = over(foreground, background.colour);
    const a = luminance(colour);
    const b = luminance(background.colour);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    checked++;
    if (ratio < (large ? 3 : 4.5)) add('color-contrast', e, ratio.toFixed(2) + ' at ' + size + 'px, ' + style.color + ' on rgb(' + [background.colour.r, background.colour.g, background.colour.b].map(Math.round).join(', ') + ')');
  }
  const counts = {};
  for (const line of out) { const rule = line.split(' @ ')[0]; counts[rule] = (counts[rule] || 0) + 1; }
  const unique = [...new Set(out)];
  return ['page ' + location.pathname + ' at ' + innerWidth + ' x ' + innerHeight + ', lang ' + document.documentElement.lang + ', horizontal overflow ' + (document.documentElement.scrollWidth - document.documentElement.clientWidth) + ' px',
    'text elements checked for contrast: ' + checked + ', skipped over a background image: ' + unknownBackground,
    'violations: ' + out.length + ' ' + JSON.stringify(counts).replace(/[{}"]/g, ''),
    ...unique.slice(0, 40)].join('\n');
})()
