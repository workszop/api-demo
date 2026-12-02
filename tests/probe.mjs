// End-to-end probe for api-demo. Uses the real APIs (Open-Meteo, NBP, AI proxy: 4 AI calls).
// Run: python3 -m http.server 8822 &  then  CLASS_CODE=<code> PLAYWRIGHT=<path to playwright/index.mjs> node tests/probe.mjs http://localhost:8822/
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.argv[2] || 'http://localhost:8822/';
const CODE = process.env.CLASS_CODE || '';
if (!CODE) { console.error('Set CLASS_CODE (an EDU- class code for app api-demo on the edu-gateway Worker).'); process.exit(2); }
const SHOTS = new URL('./shots/', import.meta.url).pathname;
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  – ' + info : ''}`); };

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
// the NBP 404 is the lesson; the browser logs it as a resource error
page.on('console', m => { if (m.type() === 'error' && !/Brak danych|status of 40[01]/.test(m.text())) errors.push(m.text()); });
const main = () => page.locator('main');
const attr = (sel, a) => page.locator(sel).first().getAttribute(a);
const shot = async name => { await page.waitForTimeout(450); return page.screenshot({ path: SHOTS + name + '.png', fullPage: true }); };
const waitStatus = (sel, notVal = 'loading') => page.waitForFunction(([s, v]) => { const el = document.querySelector(s); return el && el.dataset.status !== v && el.dataset.status !== 'idle'; }, [sel, notVal], { timeout: 30000 });

await page.goto(BASE + '?lang=pl');
await page.evaluate(() => localStorage.clear());
await page.goto(BASE + '?lang=pl#start');
await page.waitForFunction(() => document.documentElement.classList.contains('app-ready'));

// ─── Start ───
check('start screen', await attr('main', 'data-screen') === 'start');
check('title in top bar', (await page.locator('h1.edu-app-title').textContent()) === 'Jak działa API');
check('html lang pl', await page.evaluate(() => document.documentElement.lang) === 'pl');
check('logo is ink mark', await page.evaluate(() => document.querySelector('.edu-logo').naturalWidth > 0));
check('favicon link', await page.evaluate(async () => (await fetch(document.querySelector('link[rel=icon]').href)).status === 200));
await shot('01-start');
await page.click('[data-act="play"]');
await page.waitForFunction(() => document.querySelector('#analogy')?.dataset.played === 'true', null, { timeout: 8000 });
check('analogy played → first task ticked', await attr('[data-todo="start"] li', 'data-done') === 'true');

// Home click when hash already current
await page.click('[data-go="start"]');
check('clicking current step keeps start', await attr('main', 'data-screen') === 'start');

// ─── Weather ───
await page.keyboard.press('ArrowRight');
check('arrow → weather', await attr('main', 'data-screen') === 'weather');
const url1 = await attr('#lab-weather', 'data-url');
await page.click('[data-act="wx-send"]');
await waitStatus('#lab-weather');
check('weather 200', await attr('#lab-weather', 'data-http') === '200');
check('app view rendered', await page.locator('.wx').count() === 1);
await page.click('[data-city="zakopane"].pill');
const url2 = await attr('#lab-weather', 'data-url');
check('city changes URL (lat/lon)', url1 !== url2 && /latitude=49\.3/.test(url2), url2);
await page.click('[data-act="wx-send"]');
await waitStatus('#lab-weather');
check('weather 200 for 2nd city', await attr('#lab-weather', 'data-http') === '200' && await attr('.wx', 'data-wx-city') === 'zakopane');
await page.click('label.check:has([data-field="weather_code"])');
check('field toggle changes URL', !(await attr('#lab-weather', 'data-url')).includes('weather_code'));
await page.click('[data-act="wx-send"]');
await waitStatus('#lab-weather');
const json = await page.locator('#wxJson').textContent();
check('dropped field absent in JSON current', !/"weather_code":\s*-?\d/.test(json));
check('weather tasks all done', await page.locator('[data-todo="weather"] li[data-done="true"]').count() === 3);
check('next is primary after done', await page.locator('[data-next].edu-btn').count() === 1);
// off-path: no fields
await page.click('label.check:has([data-field="temperature_2m"])');
check('no fields → send disabled + message', await page.locator('[data-act="wx-send"]').isDisabled() && await page.locator('.callout.tone-red').count() === 1);
await page.click('label.check:has([data-field="temperature_2m"])');
await shot('02-weather');

// ─── NBP ───
await page.click('[data-go="nbp"]');
check('default date is a weekend', (await page.locator('#lab-nbp .edu-chip.chip-yellow').count()) === 1);
check('calculator empty before a rate', await page.locator('#calcBody .empty').count() === 1);
await page.click('[data-act="nbp-send"]');
await waitStatus('#lab-nbp');
check('NBP Sunday → 404', await attr('#lab-nbp', 'data-http') === '404');
const respHead = page.locator('[data-view="nbp"] .sec:not(.stone) .card').first().locator('.card-head');
check('404 shown red, not green', await respHead.locator('.chip-red').count() === 1 && await respHead.locator('.chip-green').count() === 0);
await page.fill('#nbpDate', '2026-11-27');
await page.locator('#nbpDate').dispatchEvent('change');
check('date changes URL', (await attr('#lab-nbp', 'data-url')).includes('2026-11-27'));
await page.click('[data-act="nbp-send"]');
await waitStatus('#lab-nbp');
check('NBP Friday → 200', await attr('#lab-nbp', 'data-http') === '200');
await page.click('[data-mode="latest"]');
check('latest mode drops date from URL', !(await attr('#lab-nbp', 'data-url')).includes('2026-'));
await page.selectOption('#nbpCur', 'USD');
check('currency changes URL', (await attr('#lab-nbp', 'data-url')).includes('/usd/'));
await page.click('[data-act="nbp-send"]');
await waitStatus('#lab-nbp');
const r1 = await attr('#calcOut', 'data-result');
await page.fill('#nbpAmount', '2500');
const r2 = await attr('#calcOut', 'data-result');
check('calculator reacts to amount', r1 !== r2 && Number(r2) > Number(r1), `${r1} → ${r2}`);
check('NBP tasks all done', await page.locator('[data-todo="nbp"] li[data-done="true"]').count() === 3);
await shot('03-nbp');

// ─── AI ───
await page.click('[data-go="ai"]');
check('AI send blocked without a code', await page.locator('[data-act="ai-send"]').isDisabled() && await attr('#lab-ai', 'data-code-ok') === 'false');
check('class code field in the sticky top menu', await page.locator('.stepbar #classCode').count() === 1 && await page.locator('main #classCode').count() === 0);
await page.fill('#classCode', 'zly-kod-123');
await page.click('[data-act="code-check"]');
await page.waitForSelector('[data-code-state]');
check('wrong code rejected (401)', await attr('[data-code-state]', 'data-code-state') === 'bad' && await page.locator('[data-act="ai-send"]').isDisabled());
await page.fill('#classCode', CODE);
await page.keyboard.press('Enter');
await page.waitForSelector('[data-code-state="ok"]');
check('right code accepted, send enabled', !(await page.locator('[data-act="ai-send"]').isDisabled()) && await page.locator('[data-todo="ai"] li[data-done="true"]').count() === 1);
{ const hdr = await page.locator('#aiHeaders').textContent(); const tok = await page.evaluate(() => localStorage.getItem('eduGateway.api-demo.token') || '');
  check('shown headers: Bearer + X-App, code and token masked', hdr.includes('Authorization: Bearer') && hdr.includes('X-App: api-demo') && hdr.includes('/v1/chat') && !hdr.includes(CODE) && tok.length > 10 && !hdr.includes(tok)); }
const body1 = await page.locator('#aiBodyPre').textContent();
check('request body has no key', !/sk-|Bearer/.test(body1) && body1.includes('gpt-6-luna'));
await page.click('[data-act="ai-send"]');
await waitStatus('#lab-ai');
check('AI 200', await attr('#lab-ai', 'data-http') === '200', await page.locator('#aiAnswer').textContent().catch(() => 'no answer'));
check('token usage shown', Number(await attr('#aiUsage', 'data-in')) > 0 && Number(await attr('#aiUsage', 'data-out')) > 0);
await page.click('[data-style="kid"].pill');
const body2 = await page.locator('#aiBodyPre').textContent();
check('style changes system prompt in body', body1 !== body2);
await page.click('[data-act="ai-send"]');
await waitStatus('#lab-ai');
check('AI tasks all done', await page.locator('[data-todo="ai"] li[data-done="true"]').count() === 3);
await shot('04-ai');

// ─── Combine ───
await page.click('[data-go="combine"]');
await page.click('[data-act="combine-run"]');
await page.waitForFunction(() => document.querySelector('[data-run="without"]')?.dataset.has === 'true', null, { timeout: 40000 });
const without = await page.locator('[data-run="without"] .answer').textContent();
check('without data: answer exists', without.length > 10, without.slice(0, 160));
const p1 = await page.locator('#cPrompt').textContent();
await page.check('#cWx'); await page.check('#cNbp');
const p2 = await page.locator('#cPrompt').textContent();
check('toggles change the prompt', p1 !== p2);
await page.click('[data-act="combine-run"]');
await page.waitForFunction(() => document.querySelector('[data-run="with"]')?.dataset.has === 'true', null, { timeout: 40000 });
const withTxt = await page.locator('[data-run="with"]').textContent();
check('with data: data block has both sources', /Open-Meteo/.test(withTxt) && /NBP/.test(withTxt));
check('with data: answer mentions a number', /\d/.test(await page.locator('[data-run="with"] .answer').textContent()), (await page.locator('[data-run="with"] .answer').textContent()).slice(0, 200));
await shot('05-combine');

// ─── Quiz ───
await page.click('[data-go="quiz"]');
check('quiz unlocked', await attr('[data-view="quiz"]', 'data-locked') === 'false');
await page.keyboard.press('9');
check('out-of-range key ignored', await page.locator('[data-q="0"][data-answered="true"]').count() === 0);
for (const k of ['1', '2', '3', '1', '1']) await page.keyboard.press(k);
check('results shown', await page.locator('#results').count() === 1);
check('score = 4 (last answer wrong)', await attr('#results', 'data-score') === '4');
// language switch mid-state
await page.click('#langSeg [data-lang="en"]');
check('EN title', (await page.locator('h1.edu-app-title').textContent()) === 'How an API works' && await page.evaluate(() => document.documentElement.lang) === 'en');
check('score kept after lang switch', await attr('#results', 'data-score') === '4');
await shot('06-quiz-en');
await page.click('#langSeg [data-lang="pl"]');

// persistence
await page.reload();
await page.waitForFunction(() => document.documentElement.classList.contains('app-ready'));
check('progress survives refresh', (await attr('main', 'data-done')).split(',').length === 6, await attr('main', 'data-done'));

// reset with confirmation
await page.click('[data-act="reset-ask"]');
await page.click('[data-act="reset-no"]');
check('reset cancel keeps progress', (await attr('main', 'data-done')).length > 0);
await page.click('[data-act="reset-ask"]');
await page.click('[data-act="reset-yes"]');
check('reset clears progress', await attr('main', 'data-done') === '' && await attr('main', 'data-screen') === 'start');

// quiz locked on fresh state
await page.click('[data-go="quiz"]');
check('quiz locked with message', await attr('[data-view="quiz"]', 'data-locked') === 'true' && await page.locator('.callout[role=status]').count() === 1);

// corrupted storage
await page.evaluate(() => localStorage.setItem('apiDemo.v1', '{"screen":"nope","weather":{"fields":"x"},"quiz":{"answers":5}}'));
await page.goto(BASE + '#start'); await page.reload();
await page.waitForFunction(() => document.documentElement.classList.contains('app-ready'));
check('corrupted storage → start, no crash', await attr('main', 'data-screen') === 'start');
await page.click('[data-go="weather"]');
check('corrupted fields repaired', (await attr('#lab-weather', 'data-fields')).length > 0);

// widths
for (const [w, h] of [[1920, 1080], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  for (const s of ['start', 'weather', 'nbp', 'ai', 'combine', 'quiz']) {
    await page.click(`[data-go="${s}"]`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) check(`no horizontal scroll ${s} @${w}`, false, `${over}px`);
  }
  check(`no horizontal scroll on any view @${w}`, !results.some(r => !r.ok && r.name.endsWith('@' + w)));
  if (w === 1920) check('gutter ~15% @1920', Math.abs(await page.evaluate(() => document.querySelector('.page-head').getBoundingClientRect().left + parseFloat(getComputedStyle(document.querySelector('.page-head')).paddingLeft)) - 288) < 4);
}
await page.click('[data-go="weather"]');
await page.waitForTimeout(600);
check('step nav is one row @390', await page.evaluate(() => document.querySelector('#stepNav').getBoundingClientRect().height < 70));
await shot('07-weather-390');

// brand bar scrolls away, step nav stays
await page.setViewportSize({ width: 1440, height: 900 });
await page.click('[data-go="start"]');
await page.evaluate(() => window.scrollTo(0, 800));
await page.waitForTimeout(100);
const bars = await page.evaluate(() => ({ head: document.querySelector('.edu-header').getBoundingClientRect().bottom, nav: document.querySelector('.stepbar').getBoundingClientRect().top }));
check('logo bar scrolls out, step nav sticks', bars.head <= 0 && bars.nav === 0, JSON.stringify(bars));

// documentation links in every lab
await page.setViewportSize({ width: 1440, height: 900 });
const want = { weather: ['weather'], nbp: ['nbp'], ai: ['ai'], combine: ['weather', 'nbp', 'ai'] };
for (const [view, keys] of Object.entries(want)) {
  await page.click(`[data-go="${view}"]`);
  const got = await page.$$eval('.doc-link', els => els.map(e => ({ k: e.dataset.doc, href: e.href, target: e.target, rel: e.rel })));
  check(`docs links in ${view}`, JSON.stringify(got.map(g => g.k)) === JSON.stringify(keys) && got.every(g => g.href.startsWith('https://') && g.target === '_blank' && g.rel.includes('noopener')), got.map(g => g.href).join(' '));
}
await page.click('[data-go="nbp"]');
await page.click('#langSeg [data-lang="en"]');
check('NBP docs switch to English page', (await attr('.doc-link[data-doc="nbp"]', 'href')).endsWith('/en.html'));
await page.click('#langSeg [data-lang="pl"]');

// ─── ?code= in the URL activates automatically and is removed from the address bar ───
{ const p2 = await ctx.newPage(); p2.setDefaultTimeout(8000);
  await p2.goto(BASE + '?lang=pl'); await p2.evaluate(() => localStorage.clear());
  await p2.goto(BASE + '?lang=pl&code=' + encodeURIComponent(CODE) + '#ai');
  await p2.waitForSelector('[data-code-state="ok"]');
  check('?code= activates without typing', await p2.locator('[data-act="ai-send"]').isDisabled() === false);
  check('?code= removed from the address bar', !p2.url().includes('code=') && p2.url().includes('lang=pl'), p2.url().replace(CODE, '<code>'));
  await p2.close(); }
check('no console/page errors', errors.length === 0, errors.join(' | ').slice(0, 300));
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
