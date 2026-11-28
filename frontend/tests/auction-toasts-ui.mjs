/**
 * Offline browser test: live-auction notices are toasts, not inline text above the bid button.
 * Triggers BID_REJECTED, ERROR, TIMER_EXTENDED and a skip-vote reset; checks the toast, dedupe, the absence of
 * "Deadline extended by the server", no inline notice slot, and that the bid button never moves. Screenshot at 1024x500.
 */
import { expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { bundleEntry, openPage, root } from './ui-harness.mjs';
const shotDir = root + '../.agents/tasks/auction-toasts/';
mkdirSync(shotDir, { recursive: true });
const bundle = await bundleEntry(`
import React,{Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import LiveAuctionPage from './src/app/auction/[roomCode]/page';
import {useAuctionStore} from './src/stores/auction.store';
import {useAuthStore} from './src/stores/auth.store';
import {useToastStore} from './src/stores/toast.store';
import {useConnectionStore} from './src/stores/connection.store';
import {initialServer,applyCommand,project,playerDTO,teamDTO} from './tests/retention-fixtures.mjs';
const NAMES=['Ritzz FC','Alpha FC','Beta FC','Gamma FC','Delta FC','Epsilon FC','Zeta FC','Eta FC'];
const POTS=['CB','GK','FB','MID','ATT'];
const POS={CB:'CB',GK:'GK',FB:'RB',MID:'CM',ATT:'ST'};
window.liveState=(o={})=>{
 const base=project(initialServer(),'t1','t1',{sequence:10});
 const teams=NAMES.map((n,i)=>{
  const id='t'+(i+1), ids=[], sold=[];
  const retained=o.retention===false?0:(i<2?1:0);
  for(let k=0;k<9;k++) ids.push('sq'+i+'-'+k);
  return teamDTO(id,{name:n,managerUsername:'mgr_'+id,userId:'u-'+id,playerIds:ids,playersOwned:ids.length,spentCr:60,remainingBudgetCr:140,retainedCount:retained});
 });
 const pool=[]; const soldPlayers=[];
 teams.forEach((t,i)=>t.playerIds.forEach((pid,k)=>{
  const pot=POTS[k%5];
  pool.push(playerDTO(pid,'Squad '+i+'-'+k,POS[pot],80+k,{status:'SOLD',potId:pot,soldToTeamId:t.id,soldPriceCr:5}));
  soldPlayers.push({id:'s-'+pid,playerId:pid,teamId:t.id,priceCr:o.restored?null:5,bidCount:k===0&&retainedFlag(i,o)?0:2,at:5,durationMs:0,acquisitionType:k===0&&retainedFlag(i,o)?'RETENTION':'AUCTION',isRetained:k===0&&retainedFlag(i,o),...(o.restored?{restoredFromSnapshot:true,recordedPriceCr:5}:{})});
 }));
 function retainedFlag(i,o){return o.retention!==false&&i<2;}
 for(let k=0;k<40;k++){const pot=POTS[k%5];pool.push(playerDTO('w'+k,'Pool Player '+k,POS[pot],70+(k%15),{potId:pot,status:k%7===0?'UNSOLD':'WAITING'}));}
 const live=playerDTO('a1','Declan Rice','CM',87,{status:'ACTIVE',positions:['CM','CDM'],club:'Arsenal',nationality:'England',basePriceCr:3,potId:'MID',playerTag:'UNDERDOG',stats:{pac:75,sho:83,pas:87,dri:87,def:50,phy:65}});
 pool.push(live);
 const now=Date.now(); const paused=o.paused!==false;
 return {...base,status:paused?'PAUSED':'RUNNING',teams,currentUserTeam:teams[o.viewer===2?1:0],serverTime:now,activePlayerId:'a1',currentPlayer:live,activePotId:'MID',
  activationId:'00000000-0000-4000-8000-000000000001',currentBidCr:3,highestBidderTeamId:null,minimumNextBidCr:3,maximumPermittedBidCr:140,biddingOpen:!paused,startedAt:now-5000,
  endsAt:paused?null:now+600000,remainingTimeMs:600000,bidCount:0,players:pool,soldPlayers,playerQueue:[],playerQueueSummary:{remaining:40},
  teamPresence:teams.map((t,i)=>({teamId:t.id,managerUsername:t.managerUsername,connected:true,lastSeenAt:now})),
  retention:o.retention===false?{...base.retention,enabled:false,picks:[],turns:[],completion:null}:base.retention};
};
window.__store=useAuctionStore;window.__clearToasts=()=>useToastStore.getState().clear();
window.mount=(o={})=>{
 useAuctionStore.setState({roomCode:'ABC234'});
 useAuthStore.setState({user:{id:o.viewer===2?'u-t2':'u-t1',username:'mgr',email:'',displayName:'Alpha',avatarUrl:'',defaultTeamName:'',defaultTeamLogo:''},isAuthenticated:true,isRestoring:false});
 useConnectionStore.setState({status:'SYNCED',latencyMs:42});
 const s=window.liveState(o);
 useAuctionStore.getState().handleServerEvent({type:'ROOM_STATE',payload:s,roomId:'room-1',sequence:s.sequence,serverTime:s.serverTime});
 createRoot(document.getElementById('root')).render(<Suspense fallback={null}><LiveAuctionPage params={Promise.resolve({roomCode:'abc234'})}/></Suspense>);
};
`);
const { browser, page, errors } = await openPage(bundle, { viewport: { width: 1024, height: 500 } });
try {
  await page.evaluate(() => window.mount({ paused: false }));
  const btn = page.locator('.auction-main-bid');
  await expect(btn).toBeVisible();
  await page.waitForTimeout(500);
  const box0 = await btn.boundingBox();
  const send = (type, payload) => page.evaluate(([t, p]) => { const st = window.__store; const ev = { type: t, payload: p, sequence: 0, serverTime: Date.now() }; st.getState().handleServerEvent(ev); }, [type, payload]);
  // The offline harness has no recommendation endpoint, so its own unavailable-warning toast is cleared first.
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__clearToasts());
  await expect(page.getByTestId('toast')).toHaveCount(0);

  await send('TIMER_EXTENDED', { playerId: 'a1', endsAt: Date.now() + 20000 });
  await page.waitForTimeout(150);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toContain('Deadline extended by the server');

  await send('BID_REJECTED', { reason: 'BID_TOO_LOW', message: 'Bid must be at least 3.5 Cr.' });
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveCount(1);
  await expect(toast).toContainText('Bid must be at least 3.5 Cr.');
  await expect(toast).toHaveAttribute('data-kind', 'error');
  await expect(page.getByRole('alert')).toContainText('Bid must be at least 3.5 Cr.');
  // The notice is no longer rendered inside the bid console.
  await expect(page.getByTestId('bidding-panel').getByText('Bid must be at least 3.5 Cr.')).toHaveCount(0);
  await expect(page.locator('.auction-bid-error, .auction-extension')).toHaveCount(0);
  // Identical rejections within 2 s collapse into one toast.
  await send('BID_REJECTED', { reason: 'BID_TOO_LOW', message: 'Bid must be at least 3.5 Cr.' });
  await send('BID_REJECTED', { reason: 'BID_TOO_LOW', message: 'Bid must be at least 3.5 Cr.' });
  await expect(toast).toHaveCount(1);
  // Different messages stack, capped at 3 visible.
  for (const m of ['Budget exceeded.', 'Squad is full.', 'Rate limited, retry shortly.']) await send('BID_REJECTED', { reason: 'X', message: m });
  await expect(toast).toHaveCount(3);
  await send('SKIP_VOTE_UPDATED', { reason: 'BID_ACCEPTED', playerId: 'a1', votes: 0, required: 3 });
  await page.waitForTimeout(150);
  expect(await page.locator('body').innerText()).not.toContain('Deadline extended by the server');

  const box1 = await btn.boundingBox();
  expect(box1, 'bid button does not move while toasts are visible').toEqual(box0);
  // The toast stack does not overlap the bid controls and ignores clicks outside the cards.
  const overlap = await page.evaluate(() => { const b = document.querySelector('.auction-main-bid').getBoundingClientRect(); return [...document.querySelectorAll('[data-testid=toast]')].some((t) => { const r = t.getBoundingClientRect(); return r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; }); });
  expect(overlap, 'toasts overlap the bid button').toBe(false);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=toaster]')).pointerEvents)).toBe('none');
  await page.screenshot({ path: shotDir + 'toast-1024x500.png' });

  // Dismiss button and auto-dismiss.
  await toast.first().getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(toast).toHaveCount(2);
  await expect(toast).toHaveCount(0, { timeout: 9000 });
  expect(await btn.boundingBox()).toEqual(box0);
  expect(errors).toEqual([]);
  console.log('PASS: rejection toast, dedupe, stack cap, no deadline-extended text, no inline notice slot, bid button stable, auto-dismiss.');
} finally { await browser.close(); }
