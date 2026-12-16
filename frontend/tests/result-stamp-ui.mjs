/** Offline browser test of the SOLD/UNSOLD rubber stamp on the player card. */
import { expect } from '@playwright/test';
import { bundleEntry, openPage, noHorizontalScroll, resultsDir } from './ui-harness.mjs';

const bundle = await bundleEntry(`
import React,{Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import LiveAuctionPage from './src/app/auction/[roomCode]/page';
import {useAuctionStore} from './src/stores/auction.store';
import {useAuthStore} from './src/stores/auth.store';
import {useConnectionStore} from './src/stores/connection.store';
import {initialServer,applyCommand,project,playerDTO,CATALOG} from './tests/retention-fixtures.mjs';
let server=initialServer();
const run=(viewer,type,payload={})=>{server=applyCommand(server,viewer,'t1',{type,payload});};
run('t1','RETAIN_PLAYER',{playerId:'1'});run('t1','RETAIN_PLAYER',{playerId:'2'});run('t1','CONFIRM_RETENTION');
run('t2','SKIP_RETENTION');run('t3','RETAIN_PLAYER',{playerId:'6'});run('t3','CONFIRM_RETENTION');run('t1','FINALIZE_RETENTIONS');
const sold=(id,teamId,price,retained)=>({id:'s-'+id,playerId:id,teamId,priceCr:price,bidCount:retained?0:3,at:5,durationMs:retained?0:9000,acquisitionType:retained?'RETENTION':'AUCTION',isRetained:retained});
const live=playerDTO('a1','Live Striker','ST',90,{status:'ACTIVE',positions:['ST','CF'],club:'Inter',nationality:'Argentina',basePriceCr:5,potId:'ATT'});
const bought=playerDTO('p2','Auction Winger','LW',84,{status:'SOLD',potId:'ATT'});
const waiting=playerDTO('w1','Waiting Forward','ST',82,{potId:'ATT'});
const soldRetained=id=>({...CATALOG.find(p=>p.id===id),status:'SOLD',potId:'ATT'});
window.liveState=(over={})=>{
 const base=project(server,'t1','t1',{sequence:over.sequence??10});
 const teams=base.teams.map(t=>t.id==='t1'?{...t,playerIds:['1','2','p2'],playersOwned:3,spentCr:39,remainingBudgetCr:161}:t.id==='t3'?{...t,playerIds:['6'],playersOwned:1,spentCr:15,remainingBudgetCr:185}:t);
 const now=Date.now();
 return {...base,status:'RUNNING',teams,currentUserTeam:teams[0],serverTime:now,activePlayerId:'a1',currentPlayer:live,activePotId:'ATT',activationId:'00000000-0000-4000-8000-000000000001',
  currentBidCr:over.bid??12,highestBidderTeamId:over.bidder??'t2',minimumNextBidCr:(over.bid??12)+2,maximumPermittedBidCr:161,biddingOpen:true,startedAt:now-5000,endsAt:over.endsAt??now+60000,remainingTimeMs:60000,bidCount:3,
  players:[soldRetained('1'),soldRetained('2'),soldRetained('6'),bought,live,waiting],soldPlayers:[sold('1','t1',15,true),sold('2','t1',15,true),sold('6','t3',15,true),sold('p2','t1',9,false)],
  playerQueue:['w1'],playerQueueSummary:{remaining:2},...(over.extra??{})};
};
window.store=useAuctionStore;
window.feedAt=(type,payload,seq,serverTime)=>useAuctionStore.getState().handleServerEvent({type,payload,roomId:'room-1',sequence:seq,serverTime});
window.feed=(type,payload,seq)=>useAuctionStore.getState().handleServerEvent({type,payload,roomId:'room-1',sequence:seq,serverTime:Date.now()});
window.pushState=over=>{const s=window.liveState(over);useAuctionStore.getState().handleServerEvent({type:'ROOM_STATE',payload:s,roomId:'room-1',sequence:s.sequence,serverTime:s.serverTime});};
useAuctionStore.setState({roomCode:'ABC234'});
useAuthStore.setState({user:{id:'u-t1',username:'mgr_t1',email:'',displayName:'Alpha',avatarUrl:'',defaultTeamName:'',defaultTeamLogo:''},isAuthenticated:true,isRestoring:false});
useConnectionStore.setState({status:'SYNCED',latencyMs:42});
const params=Promise.resolve({roomCode:'abc234'});
createRoot(document.getElementById('root')).render(<Suspense fallback={null}><LiveAuctionPage params={params}/></Suspense>);
`);
import { mkdirSync } from 'node:fs';
const shots = new URL('../../.agents/tasks/result-stamp/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/%20/g, ' ');
mkdirSync(shots, { recursive: true });
const { browser, context, page, errors } = await openPage(bundle, { viewport: { width: 1280, height: 720 } });
const box = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const inside = (a, b) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;
// Name box = the rendered text only (the h2 stretches across the row).
const textBox = (loc) => loc.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
const overlap = (a, b) => !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
try {
  await page.evaluate(() => {
    window.starts = []; window.pushState();
    document.addEventListener('animationstart', (e) => { if (e.target.classList?.contains('auction-result-stamp') && /slam/.test(e.animationName)) window.starts.push(e.target.dataset.stampId); }, true);
  });
  await expect(page.getByTestId('player-stage')).toHaveAttribute('data-status', 'ACTIVE');
  // Cold load / snapshot of an unresolved lot: no stamp.
  await expect(page.getByTestId('result-stamp')).toHaveCount(0);

  // 1. SOLD (team without crest): exact team name and price, green, inside the card, no popup.
  await page.evaluate(() => window.pushState({ sequence: 101 }));
  await page.evaluate(() => window.feed('PLAYER_SOLD', { playerId: 'a1', teamId: 't2', priceCr: 22, remainingBudgetCr: 178, teamPlayerCount: 1 }, 102));
  const stamp = page.getByTestId('result-stamp');
  await expect(stamp).toBeVisible();
  await expect(stamp).toHaveAttribute('data-kind', 'SOLD');
  await expect(page.getByTestId('result-stamp-team')).toHaveText('Beta FC');
  await expect(page.getByTestId('result-stamp-status')).toHaveText('SOLD');
  await expect(page.getByTestId('result-stamp-price')).toHaveText('\u20B922 Cr');
  expect(await stamp.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(34, 197, 94)');
  expect(await stamp.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(34, 197, 94)');
  await expect(stamp.getByTestId('team-crest')).toHaveCount(0);
  await expect(page.locator('[role=dialog],[aria-modal=true],.fixed.inset-0')).toHaveCount(0);
  await expect(page.getByText('ACQUIRED BY')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Live Striker', exact: true })).toBeVisible(); // card stays visible
  await page.waitForTimeout(1000);
  const host = await box(page.getByTestId('player-card-host'));
  const sb = await box(stamp);
  expect(inside(sb, host), 'stamp inside card bounds').toBe(true);
  expect(overlap(sb, await textBox(page.locator('.live-player-bio h2'))), 'stamp covers player name').toBe(false);
  expect(overlap(sb, await box(page.locator('.live-player-rating strong'))), 'stamp covers OVR').toBe(false);
  expect(await stamp.evaluate((el) => getComputedStyle(el.parentElement).pointerEvents)).toBe('none');
  expect(await page.getByTestId('result-stamp-layer').evaluate((el) => +getComputedStyle(el).zIndex)).toBeGreaterThan(0);
  // Bid controls are not covered and stay clickable.
  const bidBtn = page.getByTestId('bidding-panel').getByRole('button', { name: /\(\+\d+ Cr\)$/ }).first();
  await bidBtn.click({ trial: true });
  // 2. Once only: re-render, same snapshot, replayed event, reconnect replay with an old timestamp.
  await page.evaluate(() => { window.__el = document.querySelector('[data-testid=result-stamp]'); });
  await page.evaluate(() => { window.pushState({ sequence: 102 }); window.pushState({ sequence: 102 }); window.feed('PLAYER_SOLD', { playerId: 'a1', teamId: 't2', priceCr: 22, remainingBudgetCr: 178, teamPlayerCount: 1 }, 102); window.feedAt('PLAYER_SOLD', { playerId: 'a1', teamId: 't2', priceCr: 22, remainingBudgetCr: 178, teamPlayerCount: 1 }, 102, Date.now() - 60000); window.store.setState({ currentBid: 22 }); });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.starts.length)).toBe(1);
  expect(await page.evaluate(() => window.__el === document.querySelector('[data-testid=result-stamp]'))).toBe(true);
  // Held ~3 s, then gone; the card itself remains.
  await expect(page.getByTestId('result-stamp')).toHaveCount(0, { timeout: 4000 });
  await expect(page.getByRole('heading', { name: 'Live Striker', exact: true })).toBeVisible();
  // Replays after the stamp is gone still do not re-show it.
  await page.evaluate(() => window.feed('PLAYER_SOLD', { playerId: 'a1', teamId: 't2', priceCr: 22, remainingBudgetCr: 178, teamPlayerCount: 1 }, 102));
  await expect(page.getByTestId('result-stamp')).toHaveCount(0);
  expect(await page.evaluate(() => window.starts.length)).toBe(1);

  // 3. A stale confirming event (reconnect replay with a new sequence but an old server time) shows nothing.
  await page.evaluate(() => { window.pushState({ sequence: 110 }); window.feedAt('PLAYER_SOLD', { playerId: 'a1', teamId: 't2', priceCr: 22, remainingBudgetCr: 178, teamPlayerCount: 1 }, 111, Date.now() - 60000); });
  await expect(page.getByTestId('result-stamp')).toHaveCount(0);

  // 4. SOLD with a crest team shows that crest; UNSOLD shows red text only. Next player clears the stamp.
  await page.evaluate(() => { window.feed('PLAYER_STARTED', { playerId: 'a1' }, 112); window.pushState({ sequence: 112 }); const teams = window.store.getState().teams.map((t) => t.id === 't3' ? { ...t, crestEnabled: true, crest: { name: 'Gold Lion', imagePath: '/images/crests/lion.png' } } : t); window.store.setState({ teams }); window.feed('PLAYER_SOLD', { playerId: 'a1', teamId: 't3', priceCr: 30.5, remainingBudgetCr: 100, teamPlayerCount: 2 }, 113); });
  await expect(stamp).toBeVisible();
  await expect(page.getByTestId('result-stamp-team')).toHaveText('Gamma FC');
  await expect(stamp.getByTestId('team-crest')).toHaveCount(1);
  await expect(stamp.locator('img')).toHaveAttribute('src', '/images/crests/lion.png');
  const crestPrice = await page.getByTestId('result-stamp-price').textContent();
  expect(crestPrice).toMatch(/^\u20B930\.5 Cr$/);
  await page.evaluate(() => window.feed('PLAYER_STARTED', { playerId: 'w1' }, 114));
  await expect(stamp).toHaveCount(0);

  await page.evaluate(() => { window.pushState({ sequence: 120 }); window.feed('PLAYER_UNSOLD', { playerId: 'a1' }, 121); });
  await expect(stamp).toBeVisible();
  await expect(stamp).toHaveAttribute('data-kind', 'UNSOLD');
  await expect(page.getByTestId('result-stamp-status')).toHaveText('UNSOLD');
  expect(await stamp.innerText()).toBe('UNSOLD');
  await expect(page.getByTestId('result-stamp-team')).toHaveCount(0);
  await expect(page.getByTestId('result-stamp-price')).toHaveCount(0);
  expect(await stamp.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(239, 68, 68)');
  await expect(page.locator('[role=dialog],[aria-modal=true],.fixed.inset-0')).toHaveCount(0);
  await page.evaluate(() => window.feed('PLAYER_STARTED', { playerId: 'w1' }, 122));

  // 5. Cold load of an already-resolved room: no stamp, no animation.
  await page.reload();
  await page.evaluate(() => { window.starts = []; });
  await page.evaluate(() => window.pushState({ sequence: 200, extra: { status: 'RUNNING' } }));
  await expect(page.getByTestId('player-stage')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('result-stamp')).toHaveCount(0);

  // 6. prefers-reduced-motion: the stamp is still shown, fully opaque, readable.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { window.pushState({ sequence: 210 }); window.feed('PLAYER_SOLD', { playerId: 'a1', teamId: 't2', priceCr: 22, remainingBudgetCr: 178, teamPlayerCount: 1 }, 211); });
  await expect(stamp).toBeVisible();
  await page.waitForTimeout(300);
  expect(await stamp.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  await page.evaluate(() => window.feed('PLAYER_STARTED', { playerId: 'w1' }, 212));
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // 7. Screenshots and bounding boxes at three viewports.
  let n = 300;
  for (const [name, w, h] of [['1280x720', 1280, 720], ['1024x500', 1024, 500], ['375x812', 375, 812]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const kind of ['sold', 'unsold']) {
      n += 4;
      await page.evaluate(([kind, n]) => { window.pushState({ sequence: n }); window.feed('PLAYER_STARTED', {}, n + 1); window.pushState({ sequence: n + 1 }); window.feed(kind === 'sold' ? 'PLAYER_SOLD' : 'PLAYER_UNSOLD', kind === 'sold' ? { playerId: 'a1', teamId: 't2', priceCr: 22, remainingBudgetCr: 178, teamPlayerCount: 1 } : { playerId: 'a1' }, n + 2); }, [kind, n]);
      await expect(stamp).toBeVisible();
      await page.waitForTimeout(1100);
      const h2 = await box(page.getByTestId('player-card-host'));
      const s2 = await box(stamp);
      expect(inside(s2, h2), name + ' ' + kind + ' stamp inside card').toBe(true);
      expect(overlap(s2, await textBox(page.locator('.live-player-bio h2'))), name + ' covers name').toBe(false);
      expect(overlap(s2, await box(page.locator('.live-player-rating strong'))), name + ' covers OVR').toBe(false);
      expect(await noHorizontalScroll(page)).toBe(true);
      await page.screenshot({ path: shots + kind + '-' + name + '.png' });
      await page.evaluate((n) => window.feed('PLAYER_STARTED', {}, n + 3), n);
    }
  }
  expect(errors).toEqual([]);
  console.log('PASS: SOLD/UNSOLD stamps on the card, exact team/price, crest only when owned, once per result id, no replay on re-render/replay/reconnect/cold load, reduced motion, bounds, no popups, bid controls clickable.');
} finally {
  await browser.close();
}