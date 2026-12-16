/** Offline browser test of the crest auction room, lobby panel, setup toggle and manifest. Fake socket only; never the hosted database. */
import { expect } from '@playwright/test';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { bundleEntry, openPage, noHorizontalScroll, root } from './ui-harness.mjs';

const SHOTS = 'C:/Users/ASUS/projects/Realtime -Auction/.agents/tasks/crest-auction/';
mkdirSync(SHOTS, { recursive: true });
const manifest = JSON.parse(readFileSync(root + 'public/crests/manifest.json', 'utf8'));

// ---- manifest checks: frontend and backend copies are identical and every image exists ----
{
  const backend = readFileSync(root + '../backend/data/crests/manifest.json', 'utf8');
  expect(JSON.parse(backend)).toEqual(manifest);
  expect(manifest.crests.length).toBeGreaterThanOrEqual(10);
  for (const c of manifest.crests) expect(existsSync(root + 'public' + c.image), c.image).toBe(true);
  console.log('PASS: crest manifests are identical and all images exist');
}

const bundle = await bundleEntry(`
import React,{useLayoutEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './src/app/auction/[roomCode]/auction.css';
import {CrestAuctionScreen} from './src/components/crest/CrestAuctionScreen';
import {CrestLobbyPanel} from './src/components/crest/CrestLobbyPanel';
import {useAuctionStore} from './src/stores/auction.store';
import {useConnectionStore} from './src/stores/connection.store';
import {webSocketService} from './src/services/websocket.service';
import {crestRedirect} from './src/lib/crest';
import {formatCr} from './src/lib/utils';
import {build,CRESTS} from './tests/crest-fixtures.mjs';
window.commands=[];
webSocketService.send=async c=>{window.commands.push(c);};
window.__redirect=spec=>crestRedirect(build(spec),'ABC234');
window.__formatCr=formatCr;
window.__event=e=>useAuctionStore.getState().handleServerEvent(e);
function Harness(){
 const [state,setState]=useState({spec:{},nonce:0});
 window.__show=(spec)=>setState(s=>({spec,nonce:s.nonce+1}));
 const {spec,nonce}=state;
 const snapshot=useMemo(()=>build(spec),[spec,nonce]);
 useLayoutEffect(()=>{useConnectionStore.setState({status:'SYNCED'});useAuctionStore.setState({snapshot,roomCode:'ABC234',serverTimeOffset:0});},[snapshot]);
 if(spec.mode==='lobby'){
  const crest={enabled:true,crestCount:15,baseCrestPriceLakhs:50,incrementLakhs:5,phase:'LOBBY',inventoryProcessed:false,buyback:'NONE',inventory:[],active:null,
   inventoryPreview:{label:'Custom placeholder crests (not real club logos)',total:15,crests:CRESTS.slice(0,spec.count??15).map((c,i)=>({id:c.id,name:c.name,imagePath:c.image,placeholder:true,basePriceLakhs:50,order:i+1}))}};
  return <div style={{padding:16}}><CrestLobbyPanel roomCode="ABC234" crest={crest} isHost={spec.host!==false} canStart blockedReason={spec.blocked??null}/></div>;
 }
 const isHost=(spec.host??'t1')===(spec.viewer??'t1');
 return <CrestAuctionScreen key={nonce} roomCode="ABC234" snapshot={snapshot} isHost={isHost}/>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
`);

async function open(viewport) {
  const t = await openPage(bundle, { viewport });
  await t.page.route('http://ui.test/crests/**', (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop();
    const file = root + 'public/crests/' + name;
    return existsSync(file) ? r.fulfill({ contentType: 'image/svg+xml', body: readFileSync(file) }) : r.fulfill({ status: 404 });
  });
  return t;
}
const show = (page, spec) => page.evaluate((s) => window.__show(s), spec);
const commands = (page) => page.evaluate(() => window.commands);
const clearCommands = (page) => page.evaluate(() => { window.commands.length = 0; });
const LIVE = { crestId: 'crest-01', bid: 50, by: null, remainingMs: 90000 };
const [C1, C2, C3, C4] = manifest.crests;

// ---- main flow at 1280x720 ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 720 });
  try {
    await show(page, { phase: 'CREST_AUCTION', active: LIVE, lots: { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 }, 'crest-03': { status: 'UNSOLD' } } });
    const room = page.getByTestId('crest-room');
    await expect(room).toBeVisible();
    await expect(page.getByTestId('crest-phase')).toHaveText('CREST AUCTION');
    // Main panel: crest, name, base price, current bid, status, timer, controls.
    await expect(page.getByTestId('crest-name')).toHaveText(C1.name);
    await expect(page.getByTestId('crest-base-price')).toContainText('50 Lakhs');
    await expect(page.getByTestId('crest-base-price')).toContainText('0.50 Cr');
    await expect(page.getByTestId('crest-current-bid')).toHaveText('\u20B90.50 Cr');
    await expect(page.getByTestId('crest-status')).toContainText('LIVE');
    await expect(page.getByTestId('crest-timer')).toContainText(/REMAINING\d+SEC/);
    await expect(page.getByTestId('crest-highest-bidder')).toContainText('No bids placed yet');
    await expect(page.getByTestId('crest-placeholder-tag')).toContainText('placeholder');
    await expect(page.getByTestId('crest-stage').locator('img')).toHaveAttribute('src', C1.image);
    // Team overview: every team, purse in Cr with 2 decimals, crest status, bid status.
    const rows = page.getByTestId('crest-team-row');
    await expect(rows).toHaveCount(4);
    await expect(rows.filter({ hasText: 'Alpha FC' }).getByTestId('crest-team-purse')).toHaveText('\u20B9100.00 Cr');
    await expect(rows.filter({ hasText: 'Beta FC' }).getByTestId('crest-team-purse')).toHaveText('\u20B998.80 Cr');
    await expect(rows.filter({ hasText: 'Beta FC' }).getByTestId('crest-team-crest')).toContainText(C2.name);
    await expect(rows.filter({ hasText: 'Beta FC' }).getByTestId('team-crest')).toHaveAttribute('data-crest-state', 'owned');
    await expect(rows.filter({ hasText: 'Beta FC' }).getByTestId('crest-team-bid')).toHaveText('Crest secured');
    await expect(rows.filter({ hasText: 'Gamma FC' }).getByTestId('crest-team-crest')).toHaveText('No crest yet');
    await expect(rows.filter({ hasText: 'Gamma FC' }).getByTestId('team-crest')).toHaveAttribute('data-crest-state', 'placeholder');
    await expect(rows.filter({ hasText: 'Gamma FC' }).getByTestId('crest-team-bid')).toHaveText('Can bid');
    // Inventory: four visually and semantically distinct states.
    const items = page.getByTestId('crest-inventory-item');
    await expect(items).toHaveCount(12);
    const states = await items.evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-status')))].sort());
    expect(states).toEqual(['AVAILABLE', 'LIVE', 'SOLD', 'UNSOLD']);
    const bg = await items.evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-status'), getComputedStyle(e).borderColor + '|' + getComputedStyle(e).backgroundColor])));
    expect(new Set(Object.values(bg)).size).toBe(4);
    await expect(page.locator('[data-crest-id="crest-02"]')).toContainText('Beta FC');
    // Quick raise: 55 then 60 (server-confirmed state arrives in between).
    await clearCommands(page);
    await page.getByTestId('crest-quick-5').click();
    expect(await commands(page)).toEqual([{ type: 'PLACE_CREST_BID', payload: { roomCode: 'ABC234', amountLakhs: 55, crestId: 'crest-01' } }]);
    await show(page, { phase: 'CREST_AUCTION', active: { ...LIVE, bid: 55, by: 't3' }, lots: { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 } } });
    await expect(page.getByTestId('crest-current-bid')).toHaveText('\u20B90.55 Cr');
    await expect(page.getByTestId('crest-highest-bidder')).toContainText('Gamma FC');
    await expect(page.getByTestId('crest-highest-bidder')).toContainText('@mgr_t3');
    await clearCommands(page);
    await page.getByTestId('crest-quick-5').click();
    expect((await commands(page))[0].payload.amountLakhs).toBe(60);
    await clearCommands(page);
    await page.getByTestId('crest-quick-50').click();
    expect((await commands(page))[0].payload.amountLakhs).toBe(105);
    // Custom bid: 52 is blocked in the browser, 60 is sent.
    await clearCommands(page);
    await page.getByTestId('crest-custom-input').fill('52');
    await page.getByTestId('crest-custom-submit').click();
    await expect(page.getByTestId('crest-custom-error')).toContainText('5 Lakhs');
    expect(await commands(page)).toEqual([]);
    await page.getByTestId('crest-custom-input').fill('60');
    await page.getByTestId('crest-custom-submit').click();
    expect((await commands(page))[0].payload.amountLakhs).toBe(60);
    // Highest bidder cannot raise their own bid.
    await show(page, { phase: 'CREST_AUCTION', active: { ...LIVE, bid: 55, by: 't1' } });
    await expect(page.getByTestId('crest-bid-min')).toBeDisabled();
    await expect(page.getByTestId('crest-quick-5')).toBeDisabled();
    await expect(page.getByTestId('crest-bid-disabled-reason')).toContainText('highest bidder');
    await expect(page.getByTestId('crest-bid-panel')).toContainText('YOU ARE LEADING');
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: main panel, team overview, inventory states, quick raise 55/60, custom bid validation');
}

// ---- one crest per team, feed, toasts ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 720 });
  try {
    const owned = { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 } };
    await show(page, { phase: 'CREST_AUCTION', viewer: 't2', host: 't1', active: { ...LIVE, crestId: 'crest-03', bid: 60, by: 't3' }, lots: owned });
    await expect(page.getByTestId('crest-bid-min')).toBeDisabled();
    for (const d of [5, 10, 20, 50]) await expect(page.getByTestId('crest-quick-' + d)).toBeDisabled();
    await expect(page.getByTestId('crest-custom-input')).toBeDisabled();
    await expect(page.getByTestId('crest-custom-submit')).toBeDisabled();
    await expect(page.getByTestId('crest-bid-disabled-reason')).toContainText('already owns a crest');
    await expect(page.getByTestId('crest-my-purse')).toHaveText('\u20B998.80 Cr');
    await expect(page.getByTestId('crest-team-row').filter({ hasText: 'You' }).getByTestId('team-crest')).toHaveAttribute('data-crest-state', 'owned');
    // Not the host: no host controls, no continue button.
    await expect(page.getByTestId('crest-host-controls')).toHaveCount(0);
    await expect(page.getByTestId('continue-to-player-auction')).toHaveCount(0);
    // Activity feed: placed / raised / sold / acquired / unsold lines from persisted entries (newest first).
    await show(page, { phase: 'CREST_AUCTION', viewer: 't1', active: { ...LIVE, crestId: 'crest-03', bid: 60, by: 't3' }, lots: { ...owned, 'crest-04': { status: 'UNSOLD' } },
      activity: [
        { kind: 'CREST_UNSOLD', crestId: 'crest-04', crestName: C4.name },
        { kind: 'CREST_BID', crestId: 'crest-03', crestName: C3.name, teamName: 'Gamma FC', teamId: 't3', amountLakhs: 60 },
        { kind: 'CREST_BID', crestId: 'crest-03', crestName: C3.name, teamName: 'Delta FC', teamId: 't4', amountLakhs: 55 },
        { kind: 'CREST_SOLD', crestId: 'crest-02', crestName: C2.name, teamName: 'Beta FC', teamId: 't2', amountLakhs: 120 },
        { kind: 'CREST_BID', crestId: 'crest-02', crestName: C2.name, teamName: 'Beta FC', teamId: 't2', amountLakhs: 120 },
        { kind: 'CREST_BID', crestId: 'crest-02', crestName: C2.name, teamName: 'Gamma FC', teamId: 't3', amountLakhs: 115 },
      ] });
    const kinds = await page.getByTestId('crest-activity-entry').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
    expect(kinds).toEqual(['UNSOLD', 'BID_RAISED', 'BID_PLACED', 'ACQUIRED', 'SOLD', 'BID_RAISED', 'BID_PLACED']);
    await expect(page.getByTestId('crest-activity-feed')).toContainText('Beta FC acquired');
    await expect(page.getByTestId('crest-activity-feed')).toContainText('went unsold');
    // Toasts only from backend events.
    await page.evaluate(() => window.__event({ type: 'CREST_SOLD', roomId: 'room-1', sequence: 50, serverTime: Date.now(), payload: { crestId: 'crest-03', teamId: 't1', priceLakhs: 120, remainingBudgetCr: 98.8, crestSpentCr: 1.2 } }));
    await expect(page.getByText(`You acquired ${C3.name} for 120 Lakhs.`)).toBeVisible();
    await page.evaluate(() => window.__event({ type: 'CREST_UNSOLD', roomId: 'room-1', sequence: 51, serverTime: Date.now(), payload: { crestId: 'crest-04' } }));
    await expect(page.getByText(`${C4.name} went unsold.`)).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: crest owner is locked out, feed shows backend-confirmed lines, toasts come from events');
}

// ---- buyback, host controls, completion, redirect ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 900 });
  try {
    const afterPass = { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 }, 'crest-03': { status: 'UNSOLD' }, 'crest-04': { status: 'UNSOLD' } };
    // Decision point: host sees START / SKIP, a normal team only waits.
    await show(page, { phase: 'CREST_AUCTION', inventoryProcessed: true, lots: afterPass });
    await expect(page.getByTestId('crest-host-controls')).toBeVisible();
    await expect(page.getByTestId('unsold-crests-section')).toContainText('UNSOLD CRESTS');
    await expect(page.getByTestId('unsold-crests-section').getByTestId('crest-inventory-item')).toHaveCount(2);
    await clearCommands(page);
    await page.getByTestId('start-crest-buyback').click();
    expect((await commands(page))[0].type).toBe('START_CREST_BUYBACK');
    await clearCommands(page);
    await page.getByTestId('skip-crest-buyback').click();
    await page.getByRole('button', { name: 'Skip buyback' }).last().click();
    expect((await commands(page))[0].type).toBe('SKIP_CREST_BUYBACK');
    await show(page, { phase: 'CREST_AUCTION', inventoryProcessed: true, viewer: 't3', host: 't1', lots: afterPass });
    await expect(page.getByTestId('crest-host-controls')).toHaveCount(0);
    await expect(page.getByTestId('start-crest-buyback')).toHaveCount(0);
    await expect(page.getByTestId('crest-host-waiting')).toBeVisible();
    // Buyback live: eligible team can bid, crest owner cannot; host can end it.
    const buyback = { phase: 'CREST_BUYBACK', inventoryProcessed: true, buyback: 'ACTIVE', active: { crestId: 'crest-03', bid: 50, by: null }, lots: { ...afterPass, 'crest-03': { status: 'UNSOLD', buyback: true }, 'crest-04': { status: 'UNSOLD', buyback: true } } };
    await show(page, { ...buyback, viewer: 't3', host: 't1' });
    await expect(page.getByTestId('crest-phase')).toHaveText('CREST BUYBACK');
    await expect(page.getByTestId('crest-bid-min')).toBeEnabled();
    await expect(page.getByTestId('crest-host-controls')).toHaveCount(0);
    await show(page, { ...buyback, viewer: 't2', host: 't1' });
    await expect(page.getByTestId('crest-bid-min')).toBeDisabled();
    await expect(page.getByTestId('crest-bid-disabled-reason')).toContainText('already owns a crest');
    await show(page, { ...buyback, viewer: 't1', host: 't1' });
    await clearCommands(page);
    await page.getByTestId('end-crest-buyback').click();
    await page.getByRole('button', { name: 'End buyback' }).last().click();
    expect((await commands(page))[0].type).toBe('END_CREST_BUYBACK');
    // Before CREST_COMPLETE there is no continue button, even for the host.
    await expect(page.getByTestId('continue-to-player-auction')).toHaveCount(0);
    // Complete overview.
    const complete = { phase: 'CREST_COMPLETE', inventoryProcessed: true, buyback: 'ENDED', lots: { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 }, 'crest-03': { status: 'SOLD', owner: 't3', price: 95, buyback: true }, 'crest-04': { status: 'UNSOLD' } } };
    await show(page, { ...complete, viewer: 't1', host: 't1' });
    await expect(page.getByTestId('crest-phase')).toHaveText('CREST AUCTION COMPLETE');
    const cards = page.getByTestId('crest-complete-team');
    await expect(cards).toHaveCount(4);
    await expect(cards.filter({ hasText: 'Beta FC' }).getByTestId('crest-complete-crest')).toHaveText(C2.name);
    await expect(cards.filter({ hasText: 'Beta FC' }).getByTestId('crest-complete-spend')).toHaveText('\u20B91.20 Cr');
    await expect(cards.filter({ hasText: 'Beta FC' }).getByTestId('crest-complete-purse')).toHaveText('\u20B998.80 Cr');
    await expect(cards.filter({ hasText: 'Gamma FC' }).getByTestId('crest-complete-purse')).toHaveText('\u20B999.05 Cr');
    await expect(cards.filter({ hasText: 'Alpha FC' }).getByTestId('crest-complete-crest')).toHaveText('No crest');
    await expect(page.getByTestId('crest-complete-without')).toContainText('Alpha FC, Delta FC');
    const button = page.getByTestId('continue-to-player-auction');
    await expect(button).toHaveText(/CONTINUE TO PLAYER AUCTION/);
    await clearCommands(page);
    await button.click();
    expect(await commands(page)).toEqual([{ type: 'CONTINUE_TO_PLAYER_AUCTION', payload: { roomCode: 'ABC234' } }]);
    await show(page, { ...complete, viewer: 't3', host: 't1' });
    await expect(page.getByTestId('continue-to-player-auction')).toHaveCount(0);
    await expect(page.getByTestId('crest-waiting-host')).toContainText('Waiting for the host');
    // Every client leaves together once the backend phase is PLAYER_AUCTION.
    expect(await page.evaluate(() => [window.__redirect({ phase: 'PLAYER_AUCTION', status: 'RUNNING', host: 't1' }), window.__redirect({ phase: 'PLAYER_AUCTION', host: 't1' }),
      window.__redirect({ phase: 'CREST_COMPLETE' }), window.__redirect({ phase: 'LOBBY' }), window.__redirect({ phase: 'CREST_AUCTION' }), window.__redirect({ phase: 'CREST_BUYBACK' })]))
      .toEqual(['/auction/ABC234', '/auction/ABC234', null, '/room/ABC234', null, null]);
    expect(await page.evaluate(() => window.__formatCr(98.8) + '|' + window.__formatCr(99.45) + '|' + window.__formatCr(98.5) + '|' + window.__formatCr(100))).toBe('\u20B998.8 Cr|\u20B999.45 Cr|\u20B998.5 Cr|\u20B9100 Cr');
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: buyback eligibility, host controls, completion overview, continue button, redirect rules');
}

// ---- reconnect: a fresh snapshot mid-lot restores crest, bid, bidder, deadline, ownership and purse ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 720 });
  try {
    const mid = { phase: 'CREST_AUCTION', viewer: 't4', host: 't1', active: { crestId: 'crest-05', bid: 70, by: 't3', remainingMs: 7000, bidCount: 5 }, lots: { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 } } };
    await show(page, { phase: 'CREST_AUCTION', viewer: 't4', host: 't1' });
    await show(page, mid); // simulates refresh/reconnect: the component restarts from the server snapshot only
    await expect(page.getByTestId('crest-name')).toHaveText(manifest.crests[4].name);
    await expect(page.getByTestId('crest-current-bid')).toHaveText('\u20B90.70 Cr');
    await expect(page.getByTestId('crest-highest-bidder')).toContainText('Gamma FC');
    await expect(page.getByTestId('crest-bid-count')).toHaveText('5');
    const seconds = Number((await page.getByTestId('crest-timer').innerText()).match(/\d+/)[0]);
    expect(seconds).toBeGreaterThanOrEqual(5);
    expect(seconds).toBeLessThanOrEqual(7);
    await expect(page.getByTestId('crest-team-row').filter({ hasText: 'Beta FC' }).getByTestId('crest-team-purse')).toHaveText('\u20B998.80 Cr');
    await expect(page.getByTestId('crest-team-row').filter({ hasText: 'Beta FC' }).getByTestId('crest-team-crest')).toContainText(C2.name);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: reconnect snapshot restores crest, bid, bidder, timer, ownership and purse');
}

// ---- lobby panel + setup toggle ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 900 });
  try {
    await show(page, { mode: 'lobby', count: 15 });
    await expect(page.getByTestId('crest-preview-item')).toHaveCount(15);
    await expect(page.getByTestId('crest-preview-item').first()).toContainText('Custom placeholder');
    await expect(page.getByTestId('crest-preview-label')).toContainText('not real club logos');
    await clearCommands(page);
    await page.getByTestId('start-crest-auction').click();
    expect(await commands(page)).toEqual([{ type: 'START_CREST_AUCTION', payload: { roomCode: 'ABC234' } }]);
    await show(page, { mode: 'lobby', count: 12, host: false });
    await expect(page.getByTestId('crest-preview-item')).toHaveCount(12);
    await expect(page.getByTestId('start-crest-auction')).toHaveCount(0);
    await expect(page.getByTestId('crest-waiting-for-host')).toBeVisible();
    await show(page, { mode: 'lobby', blocked: 'At least 2 teams must join first.' });
    await expect(page.getByTestId('start-crest-auction')).toBeDisabled();
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: lobby inventory preview and host-only START CREST AUCTION');
}
{
  const createBundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import CreateRoomPage from './src/app/create/page';
import {useRoomStore} from './src/stores/room.store';
import {fc27Service} from './src/services/fc27.service';
import {fc26Service} from './src/services/fc26.service';
import {api} from './src/services/api';
import {settingsToDTO} from './src/services/contract';
fc27Service.status=async(min)=>({total:169,goalkeepers:18,byPot:{GK:18},byPrice:{'1':29},minSquadSize:min??11,maxTeamsForMinSquad:15,pricing:{lowMaxOvr:83,midMaxOvr:88},lastImport:null});
fc26Service.status=async()=>({total:233,underdogs:5,byPot:{},topRatingThreshold:90,lastImport:null});
api.get=async()=>({total:0,catalogTotal:0,pots:[],players:[]});
useRoomStore.setState({createRoom:async(settings)=>{window.settings=settings;window.dto=settingsToDTO(settings);return 'ZZZ999';}});
createRoot(document.getElementById('root')).render(<CreateRoomPage/>);
`);
  for (const width of [375, 1280]) {
    const { browser, page, errors } = await openPage(createBundle, { viewport: { width, height: 1000 } });
    try {
      const toggle = page.getByTestId('crest-toggle');
      await expect(page.getByText('ENABLE CREST AUCTION')).toBeVisible();
      await expect(page.getByTestId('crest-description')).toHaveText('Allow teams to compete for their club crests before the player auction begins.');
      await expect(toggle).not.toBeChecked();
      await expect(page.getByTestId('crest-config')).toHaveCount(0);
      expect(await noHorizontalScroll(page)).toBe(true);
      // Default OFF is sent as disabled; FC26/FC27 selection stays intact.
      await page.getByTestId('player-database-fc27').click();
      await expect(page.getByTestId('player-database-fc27')).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: /create room/i }).click();
      await expect.poll(() => page.evaluate(() => window.dto?.crestAuction)).toEqual({ enabled: false, crestCount: 12 });
      expect(await page.evaluate(() => window.dto.playerPoolSource)).toBe('FC27');
    } finally { await browser.close(); }
  }
  const { browser, page, errors } = await openPage(createBundle, { viewport: { width: 1280, height: 1000 } });
  try {
    await page.getByTestId('crest-toggle').check({ force: true });
    await expect(page.getByTestId('crest-config')).toContainText('50 Lakhs');
    await page.getByTestId('crest-count').selectOption('14');
    await page.getByTestId('player-database-fc26').click();
    await page.getByRole('button', { name: /create room/i }).click();
    await expect.poll(() => page.evaluate(() => window.dto?.crestAuction)).toEqual({ enabled: true, crestCount: 14 });
    expect(await page.evaluate(() => window.dto.playerPoolSource)).toBe('FC26');
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: setup toggle ENABLE CREST AUCTION (default OFF, description, settings sent, FC26/FC27 intact)');
}

// ---- responsive layouts and screenshots ----
for (const [width, height] of [[1024, 500], [1280, 720], [375, 812]]) {
  const { browser, page, errors } = await open({ width, height });
  try {
    const live = { phase: 'CREST_AUCTION', viewer: 't1', host: 't1', active: { crestId: 'crest-01', bid: 75, by: 't3', remainingMs: 9000, bidCount: 6 },
      lots: { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 }, 'crest-03': { status: 'UNSOLD' }, 'crest-04': { status: 'SOLD', owner: 't4', price: 55 } },
      activity: [{ kind: 'CREST_BID', crestId: 'crest-01', crestName: C1.name, teamName: 'Gamma FC', teamId: 't3', amountLakhs: 75 }, { kind: 'CREST_BID', crestId: 'crest-01', crestName: C1.name, teamName: 'Delta FC', teamId: 't4', amountLakhs: 70 },
        { kind: 'CREST_SOLD', crestId: 'crest-04', crestName: C4.name, teamName: 'Delta FC', teamId: 't4', amountLakhs: 55 }, { kind: 'CREST_UNSOLD', crestId: 'crest-03', crestName: C3.name }] };
    await show(page, live);
    await expect(page.getByTestId('crest-room')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect(page.getByTestId('crest-quick-5')).toBeVisible();
    await page.screenshot({ path: SHOTS + `crest-${width}x${height}.png`, fullPage: true });
    await show(page, { phase: 'CREST_COMPLETE', viewer: 't1', host: 't1', inventoryProcessed: true, buyback: 'SKIPPED',
      lots: { 'crest-02': { status: 'SOLD', owner: 't2', price: 120 }, 'crest-04': { status: 'SOLD', owner: 't4', price: 55 }, 'crest-03': { status: 'UNSOLD' } } });
    await expect(page.getByTestId('continue-to-player-auction')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.screenshot({ path: SHOTS + `crest-complete-${width}x${height}.png`, fullPage: true });
    await show(page, { mode: 'lobby', count: 15 });
    await page.waitForTimeout(100);
    expect(await noHorizontalScroll(page)).toBe(true);
    if (width === 375 || width === 1280) await page.screenshot({ path: SHOTS + `crest-lobby-${width}x${height}.png`, fullPage: true });
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log(`PASS: ${width}x${height} has no horizontal overflow (screenshots saved)`);
}
