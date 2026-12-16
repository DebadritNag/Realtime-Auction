/** Offline browser test of SKIP CREST, decision badges, host summary, FORCE COMPLETE and CONTINUE gating. Fake socket only; never the hosted database. */
import { expect } from '@playwright/test';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { bundleEntry, openPage, noHorizontalScroll, root } from './ui-harness.mjs';

const SHOTS = 'C:/Users/ASUS/projects/Realtime -Auction/.agents/tasks/crest-skip/';
mkdirSync(SHOTS, { recursive: true });
const manifest = JSON.parse(readFileSync(root + 'public/crests/manifest.json', 'utf8'));
const [C1] = manifest.crests;

const bundle = await bundleEntry(`
import React,{useLayoutEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './src/app/auction/[roomCode]/auction.css';
import {CrestAuctionScreen} from './src/components/crest/CrestAuctionScreen';
import {useAuctionStore} from './src/stores/auction.store';
import {useConnectionStore} from './src/stores/connection.store';
import {webSocketService} from './src/services/websocket.service';
import {build} from './tests/crest-fixtures.mjs';
window.commands=[];
webSocketService.send=async c=>{window.commands.push(c);};
window.__event=e=>useAuctionStore.getState().handleServerEvent(e);
function Harness(){
 const [state,setState]=useState({spec:{},nonce:0});
 window.__show=(spec)=>setState(s=>({spec,nonce:s.nonce+1}));
 const {spec,nonce}=state;
 const snapshot=useMemo(()=>build(spec),[spec,nonce]);
 useLayoutEffect(()=>{useConnectionStore.setState({status:spec.offline?'RECONNECTING':'SYNCED'});useAuctionStore.setState({snapshot,roomCode:'ABC234',serverTimeOffset:0,teams:snapshot.teams.map(t=>({id:t.id,name:t.name}))});},[snapshot]);
 const isHost=(spec.host??'t1')===(spec.viewer??'t1');
 return <CrestAuctionScreen roomCode="ABC234" snapshot={snapshot} isHost={isHost}/>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
`);

async function open(viewport) {
  const t = await openPage(bundle, { viewport });
  await t.page.route('http://ui.test/crests/**', (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop();
    const file = root + 'public/crests/' + name;
    return existsSync(file) ? r.fulfill({ contentType: name.endsWith('.png') ? 'image/png' : 'image/svg+xml', body: readFileSync(file) }) : r.fulfill({ status: 404 });
  });
  return t;
}
const show = (page, spec) => page.evaluate((s) => window.__show(s), spec);
const commands = (page) => page.evaluate(() => window.commands);
const clearCommands = (page) => page.evaluate(() => { window.commands.length = 0; });
const LIVE = { crestId: 'barcelona', bid: 50, by: null, remainingMs: 90000 };
const SOLD_T2 = { 'real-madrid': { status: 'SOLD', owner: 't2', price: 120 } };
const decision = (page, name) => page.getByTestId('crest-team-row').filter({ hasText: name }).getByTestId('crest-team-decision');

// ---- member: button, confirmation, one command, states ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 720 });
  try {
    await show(page, { phase: 'CREST_AUCTION', viewer: 't3', host: 't1', active: LIVE, lots: SOLD_T2 });
    const button = page.getByTestId('crest-skip-button');
    await expect(button).toBeVisible();
    await expect(button).toHaveText('SKIP CREST');
    await expect(button).toBeEnabled();
    await clearCommands(page);
    await button.click();
    await expect(page.getByText('Skip the crest auction?')).toBeVisible();
    expect(await commands(page)).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();
    expect(await commands(page)).toEqual([]);
    await button.click();
    await page.getByRole('button', { name: 'Skip crest', exact: true }).click();
    expect(await commands(page)).toEqual([{ type: 'SKIP_CREST', payload: { roomCode: 'ABC234' } }]);
    // The button is locked while the command is in flight: no duplicate send.
    await expect(button).toBeDisabled();
    expect(await commands(page)).toHaveLength(1);
    // Backend confirmation arrives: badge, no button, bidding disabled, reason shown.
    await show(page, { phase: 'CREST_AUCTION', viewer: 't3', host: 't1', active: LIVE, lots: SOLD_T2, decisions: { t3: 'SKIPPED' },
      activity: [{ kind: 'CREST_SKIPPED', teamId: 't3', teamName: 'Gamma FC', detail: 'SKIP' }] });
    await expect(page.getByTestId('crest-skip-button')).toHaveCount(0);
    await expect(page.getByTestId('crest-skipped-note')).toContainText('You skipped');
    await expect(decision(page, 'Gamma FC')).toHaveText('Skipped');
    await expect(decision(page, 'Gamma FC')).toHaveAttribute('data-decision', 'SKIPPED');
    await expect(decision(page, 'Beta FC')).toHaveText('Purchased');
    await expect(decision(page, 'Alpha FC')).toHaveText('Pending');
    await expect(page.getByTestId('crest-team-row').filter({ hasText: 'Gamma FC' }).getByTestId('crest-team-bid')).toHaveText('Not eligible');
    await expect(page.getByTestId('crest-bid-min')).toBeDisabled();
    for (const d of [5, 10, 20, 50]) await expect(page.getByTestId('crest-quick-' + d)).toBeDisabled();
    await expect(page.getByTestId('crest-custom-input')).toBeDisabled();
    await expect(page.getByTestId('crest-bid-disabled-reason')).toContainText('skipped the crest auction');
    await expect(page.getByTestId('crest-my-purse')).toHaveText('\u20B9100.00 Cr');
    await expect(page.getByTestId('crest-activity-feed')).toContainText('Gamma FC skipped the crest auction');
    // Realtime toast from the backend event, wording differs for own team and others.
    await page.evaluate(() => window.__event({ type: 'CREST_TEAM_SKIPPED', roomId: 'room-1', sequence: 60, serverTime: Date.now(), payload: { teamId: 't3', via: 'SKIP', pendingCount: 2 } }));
    await expect(page.getByTestId('toast').getByText('You skipped the crest auction.')).toBeVisible();
    await page.evaluate(() => window.__event({ type: 'CREST_TEAM_SKIPPED', roomId: 'room-1', sequence: 61, serverTime: Date.now(), payload: { teamId: 't4', via: 'SKIP', pendingCount: 1 } }));
    await expect(page.getByTestId('toast').getByText('Delta FC skipped the crest auction.')).toBeVisible();
    // Purchased team: no button, a completed note.
    await show(page, { phase: 'CREST_AUCTION', viewer: 't2', host: 't1', active: LIVE, lots: SOLD_T2 });
    await expect(page.getByTestId('crest-skip-button')).toHaveCount(0);
    await expect(page.getByTestId('crest-purchased-note')).toBeVisible();
    // Highest bidder on the live lot: visible but disabled with the reason.
    await show(page, { phase: 'CREST_AUCTION', viewer: 't3', host: 't1', active: { ...LIVE, bid: 55, by: 't3' } });
    await expect(page.getByTestId('crest-skip-button')).toBeDisabled();
    await expect(page.getByTestId('crest-skip-reason')).toContainText('highest bidder');
    // Offline: disabled until the connection is synced.
    await show(page, { phase: 'CREST_AUCTION', viewer: 't3', host: 't1', active: LIVE, offline: true });
    await expect(page.getByTestId('crest-skip-button')).toBeDisabled();
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: SKIP CREST confirm sends one command, skipped/purchased/pending badges, bid lockout, toast, feed entry');
}

// ---- skipped team cannot join buyback ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 800 });
  try {
    const lots = { ...SOLD_T2, 'bayern-munich': { status: 'UNSOLD', buyback: true } };
    await show(page, { phase: 'CREST_BUYBACK', viewer: 't3', host: 't1', inventoryProcessed: true, buyback: 'ACTIVE', active: { crestId: 'bayern-munich', bid: 50, by: null }, lots, decisions: { t3: 'SKIPPED' } });
    await expect(page.getByTestId('crest-bid-min')).toBeDisabled();
    await expect(page.getByTestId('crest-bid-disabled-reason')).toContainText('skipped');
    await show(page, { phase: 'CREST_BUYBACK', viewer: 't4', host: 't1', inventoryProcessed: true, buyback: 'ACTIVE', active: { crestId: 'bayern-munich', bid: 50, by: null }, lots, decisions: { t3: 'SKIPPED' } });
    await expect(page.getByTestId('crest-bid-min')).toBeEnabled();
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: skipped team cannot bid in buyback, pending team can');
}

// ---- host: summary, pending list, force complete, continue gating ----
{
  const { browser, page, errors } = await open({ width: 1280, height: 900 });
  try {
    // 4 teams: Beta purchased, Gamma skipped, Alpha and Delta pending; queue processed, nothing unsold, no live lot.
    const idle = { phase: 'CREST_AUCTION', viewer: 't1', host: 't1', inventoryProcessed: true, buyback: 'ENDED', lots: SOLD_T2, decisions: { t3: 'SKIPPED' } };
    await show(page, idle);
    const summary = page.getByTestId('crest-decision-summary');
    await expect(summary).toBeVisible();
    await expect(page.getByTestId('crest-count-total')).toHaveText('4');
    await expect(page.getByTestId('crest-count-purchased')).toHaveText('1');
    await expect(page.getByTestId('crest-count-skipped')).toHaveText('1');
    await expect(page.getByTestId('crest-count-pending')).toHaveText('2');
    await expect(page.getByTestId('crest-count-sold')).toHaveText('1');
    await expect(page.getByTestId('crest-count-unsold')).toHaveText('0');
    await expect(page.getByTestId('crest-pending-list')).toContainText('Alpha FC, Delta FC');
    await expect(page.getByTestId('continue-to-player-auction')).toHaveCount(0);
    // FORCE COMPLETE needs a confirmation and sends exactly one command.
    await clearCommands(page);
    await page.getByTestId('force-complete-crest').click();
    await expect(page.getByText('Force-complete the crest auction?')).toBeVisible();
    expect(await commands(page)).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();
    expect(await commands(page)).toEqual([]);
    await page.getByTestId('force-complete-crest').click();
    await page.getByRole('button', { name: 'Force complete', exact: true }).click();
    expect(await commands(page)).toEqual([{ type: 'FORCE_COMPLETE_CREST', payload: { roomCode: 'ABC234' } }]);
    // Not shown while a lot is live, and not shown to non-hosts.
    await show(page, { ...idle, buyback: 'ACTIVE', phase: 'CREST_BUYBACK', active: { crestId: 'bayern-munich', bid: 50, by: null }, lots: { ...SOLD_T2, 'bayern-munich': { status: 'UNSOLD', buyback: true } } });
    await expect(page.getByTestId('force-complete-crest')).toHaveCount(0);
    await show(page, { ...idle, viewer: 't4' });
    await expect(page.getByTestId('force-complete-crest')).toHaveCount(0);
    await expect(page.getByTestId('crest-host-waiting')).toBeVisible();
    // Everyone decided: complete overview, counts, badges, CONTINUE enabled; skipped teams keep their status and full purse.
    const done = { phase: 'CREST_COMPLETE', viewer: 't1', host: 't1', inventoryProcessed: true, buyback: 'SKIPPED', lots: { ...SOLD_T2, 'bayern-munich': { status: 'UNSOLD' } } };
    await show(page, done);
    await expect(page.getByTestId('crest-count-pending')).toHaveText('0');
    await expect(page.getByTestId('crest-count-skipped')).toHaveText('3');
    await expect(page.getByTestId('crest-count-unsold')).toHaveText('1');
    await expect(page.getByTestId('crest-all-decided')).toBeVisible();
    const cards = page.getByTestId('crest-complete-team');
    await expect(cards.filter({ hasText: 'Beta FC' }).getByTestId('crest-complete-decision')).toHaveText('Purchased');
    await expect(cards.filter({ hasText: 'Alpha FC' }).getByTestId('crest-complete-decision')).toHaveText('Skipped');
    await expect(cards.filter({ hasText: 'Alpha FC' }).getByTestId('crest-complete-purse')).toHaveText('\u20B9100.00 Cr');
    await expect(cards.filter({ hasText: 'Beta FC' }).getByTestId('crest-complete-purse')).toHaveText('\u20B998.80 Cr');
    const proceed = page.getByTestId('continue-to-player-auction');
    await expect(proceed).toBeEnabled();
    await clearCommands(page);
    await proceed.click();
    expect(await commands(page)).toEqual([{ type: 'CONTINUE_TO_PLAYER_AUCTION', payload: { roomCode: 'ABC234' } }]);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log('PASS: host counts, pending list, FORCE COMPLETE confirm, CONTINUE gating, skipped teams keep full purse');
}

// ---- screenshots at three viewports ----
for (const [width, height] of [[1024, 500], [1280, 720], [375, 812]]) {
  const { browser, page, errors } = await open({ width, height });
  try {
    const live = { phase: 'CREST_AUCTION', viewer: 't3', host: 't1', active: { crestId: 'barcelona', bid: 75, by: 't2', remainingMs: 9000, bidCount: 4 },
      lots: { 'real-madrid': { status: 'SOLD', owner: 't4', price: 55 } }, decisions: { t1: 'SKIPPED' },
      activity: [{ kind: 'CREST_SKIPPED', teamId: 't1', teamName: 'Alpha FC', detail: 'SKIP' }, { kind: 'CREST_BID', crestId: 'barcelona', crestName: C1.name, teamName: 'Beta FC', teamId: 't2', amountLakhs: 75 }] };
    await show(page, live);
    await expect(page.getByTestId('crest-skip-button')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(await page.locator('ins.adsbygoogle, iframe[src*="ads"]').count()).toBe(0);
    await page.screenshot({ path: SHOTS + `crest-skip-${width}x${height}.png`, fullPage: true });
    await show(page, { phase: 'CREST_AUCTION', viewer: 't1', host: 't1', inventoryProcessed: true, buyback: 'ENDED', lots: SOLD_T2, decisions: { t3: 'SKIPPED' } });
    await expect(page.getByTestId('force-complete-crest')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.screenshot({ path: SHOTS + `crest-skip-host-${width}x${height}.png`, fullPage: true });
    await show(page, { phase: 'CREST_COMPLETE', viewer: 't1', host: 't1', inventoryProcessed: true, buyback: 'SKIPPED', lots: { ...SOLD_T2, 'bayern-munich': { status: 'UNSOLD' } } });
    await expect(page.getByTestId('continue-to-player-auction')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.screenshot({ path: SHOTS + `crest-skip-complete-${width}x${height}.png`, fullPage: true });
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
  console.log(`PASS: ${width}x${height} no horizontal overflow, no ads (screenshots saved)`);
}
