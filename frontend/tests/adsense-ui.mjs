/** Offline browser test for the Google AdSense integration. No accounts or production data; the ad network is never contacted. */
import { expect } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { bundleEntry, noHorizontalScroll } from './ui-harness.mjs';

const CLIENT = 'ca-pub-9717230296271374';

// ---- AdSlot component behaviour (esbuild bundle in headless Chrome) ----
const bundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {AdSlot} from './src/components/ads/AdSlot';
import {ADSENSE_SLOTS, ADSENSE_CLIENT, isAdRouteAllowed} from './src/lib/adsense';
window.__testPathname = new URLSearchParams(location.search).get('path') || '/home';
window.__cfg = {client: ADSENSE_CLIENT, envSlots: ADSENSE_SLOTS, allowed: Object.fromEntries(['/', '/home', '/results/ABC123', '/team/ABC123/t1', '/room/ABC123', '/room/ABC123/retention', '/room/ABC123/crest', '/auction/ABC123', '/join', '/create', '/auth/signin'].map(p => [p, isAdRouteAllowed(p)]))};
const slot = new URLSearchParams(location.search).get('slot') || undefined;
createRoot(document.getElementById('root')).render(<React.StrictMode><div style={{width:320}}><AdSlot slot={slot} format="auto" responsive /></div></React.StrictMode>);
`);

async function mount(query, setup) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => { window.__pushes = 0; let a = []; const push = a.push.bind(a); a.push = (...x) => { window.__pushes++; return push(...x); }; window.adsbygoogle = a; });
  if (setup) await setup(page);
  await page.route(/^http:\/\/ui\.test\/(\?.*)?$/, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body><div id="root"></div><script src="/test.js"></script></body>' }));
  await page.route('http://ui.test/test.js', (r) => r.fulfill({ contentType: 'application/javascript', body: bundle.js }));
  await page.goto('http://ui.test/?' + query);
  return { browser, page };
}

{
  const t = await mount('');
  expect(await t.page.evaluate(() => window.__cfg.client)).toBe(CLIENT);
  expect(Object.values(await t.page.evaluate(() => window.__cfg.envSlots)).every((v) => v === undefined)).toBe(true);
  expect(await t.page.evaluate(() => window.__cfg.allowed)).toEqual({ '/': true, '/home': true, '/results/ABC123': true, '/team/ABC123/t1': true, '/room/ABC123': false, '/room/ABC123/retention': false, '/room/ABC123/crest': false, '/auction/ABC123': false, '/join': false, '/create': false, '/auth/signin': false });
  await expect(t.page.getByTestId('ad-slot')).toHaveCount(0);
  expect(await t.page.evaluate(() => window.__pushes)).toBe(0);
  await t.browser.close();
  console.log('PASS: unset slot renders nothing; route policy allows only home/results/team');
}
{
  const t = await mount('slot=1234567890');
  const ins = t.page.locator('ins.adsbygoogle');
  await expect(ins).toHaveCount(1);
  await expect(ins).toHaveAttribute('data-ad-client', CLIENT);
  await expect(ins).toHaveAttribute('data-ad-slot', '1234567890');
  await expect(ins).toHaveAttribute('data-ad-format', 'auto');
  await expect(ins).toHaveAttribute('data-full-width-responsive', 'true');
  await expect(t.page.getByText('Advertisement', { exact: true })).toBeVisible();
  expect(await t.page.evaluate(() => window.__pushes)).toBe(1); // strict mode double effect -> still one push
  expect((await t.page.getByTestId('ad-slot').boundingBox()).height).toBeGreaterThanOrEqual(120);
  expect(await noHorizontalScroll(t.page)).toBe(true);
  await t.page.locator('ins.adsbygoogle').evaluate((el) => el.setAttribute('data-ad-status', 'unfilled'));
  await expect(t.page.getByTestId('ad-slot')).toHaveCount(0);
  expect(await t.page.evaluate(() => window.__pushes)).toBe(1);
  await t.browser.close();
  console.log('PASS: ins carries the right client/slot, pushes once under StrictMode, collapses on unfilled');
}
for (const path of ['/room/ABC123', '/room/ABC123/retention', '/room/ABC123/crest', '/auction/ABC123']) {
  const t = await mount('slot=1234567890&path=' + encodeURIComponent(path));
  await expect(t.page.getByTestId('ad-slot')).toHaveCount(0);
  expect(await t.page.evaluate(() => window.__pushes)).toBe(0);
  await t.browser.close();
}
console.log('PASS: AdSlot renders nothing on live auction and retention routes even with a slot configured');

// ---- Real Next.js app: script injected once, survives client navigation, page works with the ad script blocked ----
const port = 3187;
const server = spawn('npx', ['next', 'start', '-p', String(port)], { cwd: new URL('../', import.meta.url), shell: true, stdio: 'ignore' });
const stop = () => { spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); };
try {
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/auth/signin')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }
  const adsTxt = await (await fetch(base + '/ads.txt')).text();
  expect(adsTxt).toContain('google.com, pub-9717230296271374, DIRECT, f08c47fec0942fa0');

  for (const blocked of [false, true]) {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let adRequests = 0;
    await page.route('https://pagead2.googlesyndication.com/**', (r) => { adRequests++; return blocked ? r.abort('blockedbyclient') : r.fulfill({ contentType: 'application/javascript', body: 'window.__adScriptLoaded=(window.__adScriptLoaded||0)+1;' }); });
    await page.goto(base + '/');
    await page.waitForLoadState('networkidle');
    const scripts = () => page.locator('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]');
    await expect(scripts()).toHaveCount(1);
    expect(await scripts().first().getAttribute('src')).toContain('client=' + CLIENT);
    expect(await scripts().first().getAttribute('crossorigin')).toBe('anonymous');
    await page.evaluate(() => { window.__noReload = true; });
    await page.locator('a[href="/auth/signin"]').first().click();
    await page.waitForURL('**/auth/signin');
    await page.goBack();
    await page.waitForURL(base + '/');
    await page.locator('a[href="/auth/signin"]').first().click();
    await page.waitForURL('**/auth/signin');
    expect(await page.evaluate(() => window.__noReload)).toBe(true); // client-side navigation, no full reload
    await expect(scripts()).toHaveCount(1);
    expect(adRequests).toBe(1);
    if (!blocked) expect(await page.evaluate(() => window.__adScriptLoaded)).toBe(1);
    await expect(page.locator('main')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
    await browser.close();
    console.log(`PASS: script tag appears exactly once across client navigation (ad script ${blocked ? 'blocked, page still works' : 'served'})`);
  }
} finally {
  stop();
}
console.log('PASS: adsense-ui');