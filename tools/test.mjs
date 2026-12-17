// RE:ACT regression test — zero test framework, Playwright Core + local server.
// Run: pnpm test   (requires a local Chrome/Edge/Chromium and `pnpm install`).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import axe from 'axe-core';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}`;
const serverScript = path.join(ROOT, 'tools', 'serve.mjs');

const browserCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
].filter(Boolean);
const exe = browserCandidates.find(function (p) { return existsSync(p); });
if (!exe) {
  console.error('No local Chrome / Edge / Chromium found. Set CHROME_PATH to a Chromium-based browser executable.');
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('Assertion failed: ' + message);
  passed++;
  console.log('  ✓ ' + message);
}

const server = spawn(process.execPath, [serverScript, String(PORT), '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
let browser;
const started = Date.now();

try {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(BASE + '/');
      if (res.ok) break;
    } catch (err) { /* server still starting */ }
    await sleep(150);
  }

  /* ---------- 1. Manifest & static assets ---------- */
  console.log('Manifest & assets');
  const manifestRes = await fetch(BASE + '/manifest.webmanifest');
  check(manifestRes.ok, 'manifest.webmanifest returns 200');
  const manifest = await manifestRes.json();
  check(manifest.name.includes('反应之间') && manifest.display === 'standalone', 'manifest has app name and standalone display');
  check(manifest.icons.some((i) => i.sizes === '192x192') && manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any') && manifest.icons.some((i) => i.purpose === 'maskable'), 'manifest declares 192, 512 and maskable icons');
  for (const icon of manifest.icons) {
    const r = await fetch(BASE + '/' + icon.src);
    check(r.ok, 'icon exists: ' + icon.src);
  }
  for (const shot of manifest.screenshots) {
    const r = await fetch(BASE + '/' + shot.src);
    check(r.ok, 'screenshot exists: ' + shot.src);
  }

  /* ---------- 2. Desktop load ---------- */
  console.log('Desktop load & data');
  browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await desktop.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    window.__audioCtxs = [];
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const Wrapped = function (...args) { const ctx = new AC(...args); window.__audioCtxs.push(ctx); return ctx; };
      Wrapped.prototype = AC.prototype;
      window.AudioContext = Wrapped;
    }
  });
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  check((await page.title()).includes('反应之间'), 'document title set');
  check(await page.locator('.reaction-card').count() === 6, 'six reaction cards rendered');
  check((await page.locator('h1').innerText()).includes('正在发生'), 'hero headline rendered');
  check(await page.locator('#reactionCanvas').evaluate((c) => c.width > 100 && c.height > 100), 'reaction canvas has drawing buffer');
  check((await page.locator('#equationMain').innerText()).includes('NaHCO'), 'initial equation rendered');

  const modelCheck = await page.evaluate(() => {
    const { REACTIONS, MOLECULES } = window.ReactData;
    const count = (keys) => {
      const c = {};
      keys.forEach((key) => MOLECULES[key].atoms.forEach((a) => { c[a.el] = (c[a.el] || 0) + 1; }));
      return c;
    };
    return REACTIONS.map((r) => {
      const left = count(r.reactants), right = count(r.products);
      const els = new Set([...Object.keys(left), ...Object.keys(right)]);
      const balanced = [...els].every((el) => left[el] === right[el]);
      const ledgerOk = r.ledger.every((row) => row.before === left[row.el] && row.after === right[row.el]);
      return { id: r.id, balanced, ledgerOk };
    });
  });
  check(modelCheck.every((x) => x.balanced && x.ledgerOk), 'all six microscopic models and atom ledgers are balanced');

  /* ---------- 3. Run all six reactions + bonus actions ---------- */
  console.log('Six reactions, end to end');
  const ids = ['baking', 'peroxide', 'magnesium', 'copper', 'methane', 'electrolysis'];
  const toggleIds = new Set(['copper', 'methane']);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    await page.locator(`.reaction-card[data-reaction="${id}"]`).click();
    await page.waitForTimeout(220);
    await page.evaluate(() => window.scrollTo(0, document.querySelector('#lab').offsetTop - 86));
    await page.waitForTimeout(220);
    const card = page.locator(`.reaction-card[data-reaction="${id}"]`);
    check((await card.getAttribute('aria-pressed')) === 'true', id + ': card selected');
    check((await page.locator('#bonusBtn').isHidden()), id + ': bonus hidden before completion');
    await page.locator('#primaryBtn').click();
    check((await page.locator('#stage').getAttribute('data-phase')) === 'running', id + ': reaction starts');
    check(await page.locator('#primaryBtn').isDisabled(), id + ': primary button disabled while running');
    await page.waitForFunction(() => document.querySelector('#stage').dataset.phase === 'complete', null, { timeout: 9500 });
    await page.waitForTimeout(180);
    check((await page.locator('#progressPct').innerText()) === '100%', id + ': progress reaches 100%');
    check((await page.locator('#primaryLabel').innerText()) === '再演一次', id + ': replay label shown');
    check(!(await page.locator('#bonusBtn').isHidden()), id + ': bonus action unlocked');
    check(await page.locator('#dossierStamp').evaluate((el) => el.classList.contains('is-done')), id + ': observation stamp marked');
    await page.locator('#bonusBtn').click();
    await page.waitForTimeout(320);
    check(await page.locator('#toast').evaluate((el) => el.classList.contains('is-visible')), id + ': bonus toast visible');
    if (toggleIds.has(id)) {
      check((await page.locator('#bonusBtn').getAttribute('aria-pressed')) === 'true', id + ': toggle bonus turns on');
      await page.locator('#bonusBtn').click();
      await page.waitForTimeout(220);
      check((await page.locator('#bonusBtn').getAttribute('aria-pressed')) === 'false', id + ': toggle bonus turns off');
    } else {
      check(await page.locator('#bonusBtn').isDisabled(), id + ': one-shot bonus is busy');
      await page.waitForFunction(() => !document.querySelector('#bonusBtn').disabled, null, { timeout: 6500 });
      check(!(await page.locator('#bonusBtn').isDisabled()), id + ': one-shot bonus becomes available again');
    }
  }
  check((await page.locator('#journalBadge').innerText()) === '6/6', 'all six observation stamps recorded');
  const audio = await page.evaluate(() => ({ count: window.__audioCtxs.length, states: window.__audioCtxs.map((c) => c.state) }));
  check(audio.count === 1 && audio.states[0] === 'running', 'Web Audio context is created on first gesture and running');

  /* ---------- 4. Persistence, journal, install, sitemap & accessibility ---------- */
  console.log('Journal, persistence, install & accessibility');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  check((await page.locator('#journalBadge').innerText()) === '6/6', 'progress persists after reload');
  check(await page.locator('.reaction-card.is-done').count() === 6, 'all cards remain marked done after reload');
  await page.locator('#navJournal').click();
  await page.waitForTimeout(250);
  check(await page.locator('#journalDialog').evaluate((d) => d.open), 'journal dialog opens from header');
  check((await page.locator('#journalHeadline').innerText()).includes('全部观察完成'), 'journal shows completed headline');
  check(await page.locator('.journal-row.is-done').count() === 6, 'journal lists six done rows');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(!(await page.locator('#journalDialog').evaluate((d) => d.open)), 'Escape closes the dialog');

  await page.locator('#installButton').click();
  await page.waitForTimeout(250);
  check(await page.locator('#installDialog').evaluate((d) => d.open), 'install dialog opens from header');
  check(((await page.locator('#installLead').innerText()).length > 8), 'install dialog has guidance');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  await page.addScriptTag({ content: axe.source });
  const axeResult = await page.evaluate(async () => {
    const r = await window.axe.run(document);
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
  });
  check(axeResult.length === 0, 'axe-core finds no accessibility violations on desktop');

  /* ---------- 5. Service worker + offline deep link ---------- */
  console.log('Service worker & offline');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(900);
  const cacheInfo = await page.evaluate(async () => {
    const keys = await caches.keys();
    const cache = await caches.open(keys[0] || 'missing');
    const reqs = await cache.keys();
    return { keys, count: reqs.length, urls: reqs.map((r) => r.url) };
  });
  check(cacheInfo.keys.length === 1 && cacheInfo.keys[0].startsWith('react-between-'), 'versioned service-worker cache exists');
  check(cacheInfo.count >= 18, 'all core assets are precached');
  check(cacheInfo.urls.some((u) => u.includes('/js/audio.js')) && cacheInfo.urls.some((u) => u.includes('noto-serif-sc.woff2')), 'scripts and fonts are in the offline cache');
  await desktop.setOffline(true);
  await sleep(250);
  const offline = await desktop.newPage();
  const offlineErrors = [];
  offline.on('pageerror', (e) => offlineErrors.push(e.message));
  await offline.goto(BASE + '/?r=copper', { waitUntil: 'domcontentloaded' });
  await offline.waitForTimeout(700);
  check(await offline.locator('.reaction-card').count() === 6, 'offline deep link renders the app shell');
  check((await offline.locator('.reaction-card.is-active').getAttribute('data-reaction')) === 'copper', 'offline deep link selects the requested reaction');
  check((await offline.locator('#stageTitle').innerText()) === '铁钉换上了铜衣', 'offline deep link shows the right experiment');
  check(offlineErrors.length === 0, 'no runtime errors in offline page');
  await offline.close();
  await desktop.setOffline(false);

  /* ---------- 6. Mobile viewport ---------- */
  console.log('Mobile layout & touch');
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mobile.newPage();
  const mobileErrors = [];
  mp.on('pageerror', (e) => mobileErrors.push(e.message));
  await mp.goto(BASE + '/', { waitUntil: 'networkidle' });
  await mp.waitForTimeout(500);
  const layout = await mp.evaluate(() => {
    const r = (el) => el.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      stage: r(document.querySelector('.stage')).width,
      canvas: r(document.querySelector('.canvas-wrap')).width,
      primary: r(document.querySelector('#primaryBtn')),
      headerRight: Math.max(...[...document.querySelectorAll('.header-actions > *')].map((el) => r(el).right)),
      soundHeight: r(document.querySelector('#soundToggle')).height,
      installWidth: r(document.querySelector('#installButton')).width,
      deckScrolls: document.querySelector('#reactionDeck').scrollWidth > document.querySelector('#reactionDeck').clientWidth
    };
  });
  check(layout.overflow <= 0, 'mobile page has no horizontal overflow');
  check(layout.stage > 340 && layout.canvas > 330, 'mobile stage fills the viewport width');
  check(layout.primary.width > 250 && layout.primary.height >= 48, 'mobile primary action is a large touch target');
  check(layout.headerRight <= 390 && layout.soundHeight >= 44 && layout.installWidth >= 44, 'mobile header controls fit and are at least 44px tall');
  check(layout.deckScrolls, 'reaction selector becomes a horizontal swipe deck on mobile');
  await mp.evaluate(() => window.scrollTo(0, document.querySelector('#lab').offsetTop - 70));
  await mp.waitForTimeout(250);
  await mp.locator('#primaryBtn').tap();
  await mp.waitForTimeout(350);
  check((await mp.locator('#stage').getAttribute('data-phase')) === 'running', 'touch starts a reaction on mobile');
  await mp.locator('#journalTrigger').tap();
  await mp.waitForTimeout(250);
  check(await mp.locator('#journalDialog').evaluate((d) => d.open), 'mobile journal button opens the bottom sheet');
  const sheet = await mp.locator('#journalDialog .dialog-shell').evaluate((el) => el.getBoundingClientRect().toJSON());
  check(Math.round(sheet.bottom) === 844 && Math.round(sheet.width) === 390, 'mobile journal dialog docks to the bottom edge');
  await mp.keyboard.press('Escape');
  await mp.waitForTimeout(200);
  await mp.addScriptTag({ content: axe.source });
  const axeMobile = await mp.evaluate(async () => (await window.axe.run(document)).violations.length);
  check(axeMobile === 0, 'axe-core finds no accessibility violations on mobile');
  check(mobileErrors.length === 0, 'no runtime errors on mobile');
  await mobile.close();

  check(errors.length === 0, 'no runtime or console errors during desktop journey');
  await desktop.close();
  await browser.close();
  browser = null;

  console.log(`\nAll ${passed} checks passed in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
} catch (err) {
  console.error('\nTEST FAILED:', err.message);
  process.exitCode = 1;
} finally {
  if (browser) { try { await browser.close(); } catch (err) { /* ignore */ } }
  try { server.kill(); } catch (err) { /* ignore */ }
}
