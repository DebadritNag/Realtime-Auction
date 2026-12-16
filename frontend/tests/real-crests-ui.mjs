/**
 * Real club crests: exactly 10, every file exists under public/ and is served with 200 by the built app (`next start`, short-lived),
 * valid PNG with transparency, every <img> in the crest inventory and live panel loads (naturalWidth > 0) and keeps its aspect ratio.
 * Run `npx next build` first. Fake socket only; never the hosted database.
 */
import { expect } from '@playwright/test';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { bundleEntry, openPage, root } from './ui-harness.mjs';

const require = createRequire(root + 'package.json');
const sharp = require('sharp');
const SHOTS = 'C:/Users/ASUS/projects/Realtime -Auction/.agents/tasks/real-crests/';
mkdirSync(SHOTS, { recursive: true });
const manifest = JSON.parse(readFileSync(root + 'public/crests/manifest.json', 'utf8'));
const IDS = ['barcelona', 'real-madrid', 'bayern-munich', 'chelsea', 'arsenal', 'manchester-city', 'inter-milan', 'ac-milan', 'liverpool', 'psg'];
const NAMES = ['FC Barcelona', 'Real Madrid', 'Bayern Munich', 'Chelsea', 'Arsenal', 'Manchester City', 'Inter Milan', 'AC Milan', 'Liverpool', 'Paris Saint-Germain'];

// ---- 1. manifest + files: exactly 10, valid transparent PNGs of at least 400 px ----
const dims = {};
{
  expect(manifest.crests.map((c) => c.id)).toEqual(IDS);
  expect(manifest.crests.map((c) => c.name)).toEqual(NAMES);
  expect(manifest.crests.every((c) => c.placeholder === false)).toBe(true);
  expect(JSON.parse(readFileSync(root + '../backend/data/crests/manifest.json', 'utf8'))).toEqual(manifest);
  for (const c of manifest.crests) {
    const file = root + 'public' + c.image;
    expect(existsSync(file), c.image).toBe(true);
    const buf = readFileSync(file);
    expect([...buf.subarray(0, 8)], c.id + ' PNG magic').toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const m = await sharp(buf).metadata();
    expect(m.format).toBe('png');
    expect(m.hasAlpha, c.id + ' alpha').toBe(true);
    expect(Math.max(m.width, m.height), c.id + ' size').toBeGreaterThanOrEqual(400);
    const { data } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(data[3], c.id + ' corner pixel is transparent').toBe(0);
    dims[c.id] = m.width / m.height;
  }
  console.log('PASS: exactly 10 valid transparent PNG crests (>= 400px)');
}

// ---- 2. built app serves every crest with 200 ----
{
  expect(existsSync(root + '.next/BUILD_ID'), 'run next build first').toBe(true);
  const port = 3987;
  const server = spawn(process.execPath, [root + 'node_modules/next/dist/bin/next', 'start', '-p', String(port)], { cwd: root, stdio: 'ignore' });
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${port}/crests/manifest.json`)).ok; } catch { await new Promise((r) => setTimeout(r, 500)); } }
    expect(up, 'next start is reachable').toBe(true);
    for (const c of manifest.crests) {
      const r = await fetch(`http://127.0.0.1:${port}${c.image}`);
      expect(r.status, c.image).toBe(200);
      expect(r.headers.get('content-type')).toContain('image/png');
      expect((await r.arrayBuffer()).byteLength).toBe(readFileSync(root + 'public' + c.image).length);
    }
    for (const gone of ['crest-01.svg', 'crest-15.svg']) expect((await fetch(`http://127.0.0.1:${port}/crests/${gone}`)).status).toBe(404);
  } finally {
    if (process.platform === 'win32') { try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch { /* already gone */ } } else server.kill();
  }
  console.log('PASS: built app serves all 10 crests with 200 and the old placeholders are gone');
}

// ---- 3. rendering in the crest room ----
const bundle = await bundleEntry(`
import React,{useLayoutEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './src/app/auction/[roomCode]/auction.css';
import {CrestAuctionScreen} from './src/components/crest/CrestAuctionScreen';
import {useAuctionStore} from './src/stores/auction.store';
import {useConnectionStore} from './src/stores/connection.store';
import {webSocketService} from './src/services/websocket.service';
import {build} from './tests/crest-fixtures.mjs';
webSocketService.send=async()=>{};
function Harness(){
 const [state,setState]=useState({spec:{},nonce:0});
 window.__show=(spec)=>setState(s=>({spec,nonce:s.nonce+1}));
 const {spec,nonce}=state;
 const snapshot=useMemo(()=>build(spec),[spec,nonce]);
 useLayoutEffect(()=>{useConnectionStore.setState({status:'SYNCED'});useAuctionStore.setState({snapshot,roomCode:'ABC234',serverTimeOffset:0});},[snapshot]);
 return <CrestAuctionScreen key={nonce} roomCode="ABC234" snapshot={snapshot} isHost={true}/>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
`);

async function open(viewport) {
  const t = await openPage(bundle, { viewport });
  await t.page.route('http://ui.test/crests/**', (r) => {
    const file = root + 'public/crests/' + new URL(r.request().url()).pathname.split('/').pop();
    return existsSync(file) ? r.fulfill({ contentType: 'image/png', body: readFileSync(file) }) : r.fulfill({ status: 404 });
  });
  return t;
}
const imgInfo = (loc) => loc.evaluateAll((els) => els.map((e) => ({
  src: new URL(e.src).pathname, w: e.naturalWidth, h: e.naturalHeight, fit: getComputedStyle(e).objectFit, box: [e.clientWidth, e.clientHeight],
})));
function expectLoaded(infos, label) {
  for (const i of infos) {
    expect(i.w, `${label} ${i.src} naturalWidth`).toBeGreaterThan(0);
    expect(i.fit, `${label} ${i.src} object-fit`).toBe('contain');
    const id = i.src.replace('/crests/', '').replace('.png', '');
    expect(Math.abs(i.w / i.h - dims[id]), `${label} ${id} aspect ratio`).toBeLessThan(0.01);
  }
}

for (const [width, height, tag] of [[1280, 720, '1280x720'], [375, 812, '375x812']]) {
  const { browser, page, errors } = await open({ width, height });
  try {
    await page.evaluate((s) => window.__show(s), {
      phase: 'CREST_AUCTION', active: { crestId: 'barcelona', bid: 75, by: 't3', remainingMs: 60000, bidCount: 4 },
      lots: { 'real-madrid': { status: 'SOLD', owner: 't2', price: 120 }, 'bayern-munich': { status: 'UNSOLD' } },
    });
    await expect(page.getByTestId('crest-stage')).toBeVisible();
    await expect(page.getByTestId('crest-name')).toHaveText('FC Barcelona');
    const items = page.getByTestId('crest-inventory-item');
    await expect(items).toHaveCount(10);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    const inv = await imgInfo(items.locator('img'));
    expect(inv).toHaveLength(10);
    expectLoaded(inv, 'inventory');
    expect(new Set(inv.map((i) => i.src)).size).toBe(10);
    const names = await items.locator('b').allTextContents();
    expect(names).toEqual(NAMES);
    const stage = await imgInfo(page.getByTestId('crest-stage').locator('img'));
    expect(stage).toHaveLength(1);
    expectLoaded(stage, 'live panel');
    expect(stage[0].src).toBe('/crests/barcelona.png');
    expect(Math.min(...stage[0].box)).toBeGreaterThanOrEqual(tag === '375x812' ? 100 : 140);
    // The club name sits below the artwork in the stage.
    const art = await page.locator('.crest-stage-art').boundingBox();
    const nm = await page.getByTestId('crest-name').boundingBox();
    expect(nm.y).toBeGreaterThanOrEqual(art.y + art.height - 2);
    await page.screenshot({ path: SHOTS + `crest-room-${tag}.png`, fullPage: true });
    if (tag === '1280x720') {
      await page.getByTestId('crest-inventory').screenshot({ path: SHOTS + 'crest-inventory.png' });
      // Sold announcement: the sold crest stays on the stage with its owner.
      await page.evaluate((s) => window.__show(s), { phase: 'CREST_COMPLETE', inventoryProcessed: true, buyback: 'ENDED', viewer: 't1', host: 't1', lots: { barcelona: { status: 'SOLD', owner: 't3', price: 75 }, 'real-madrid': { status: 'SOLD', owner: 't2', price: 120 }, chelsea: { status: 'UNSOLD' } } });
      await expect(page.getByTestId('crest-complete-overview')).toBeVisible();
      const own = await imgInfo(page.getByTestId('crest-complete-overview').locator('img'));
      expect(own.length).toBeGreaterThan(0);
      expectLoaded(own, 'final ownership');
      await page.screenshot({ path: SHOTS + 'crest-final-ownership.png', fullPage: true });
    }
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}
console.log('PASS: crest inventory and live panel render all images (naturalWidth > 0, object-contain, aspect ratio preserved) at 1280x720 and 375x812');
