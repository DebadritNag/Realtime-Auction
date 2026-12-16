/** Offline browser test: the setup and join pages no longer offer "Restore Previous Auction State"; normal creation and FC26/FC27 selection still work. */
import { expect } from '@playwright/test';
import { bundleEntry, openPage } from './ui-harness.mjs';
const createBundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import CreateRoomPage from './src/app/create/page';
import {useRoomStore} from './src/stores/room.store';
import {fc27Service} from './src/services/fc27.service';
import {fc26Service} from './src/services/fc26.service';
import {api} from './src/services/api';
window.calls=[];
fc27Service.status=async(min)=>({total:169,goalkeepers:18,byPot:{GK:18},byPrice:{'1':29},minSquadSize:min??11,maxTeamsForMinSquad:15,pricing:{lowMaxOvr:83,midMaxOvr:88},lastImport:null});
fc26Service.status=async()=>({total:233,underdogs:5,byPot:{},topRatingThreshold:90,lastImport:null});
api.get=async(path)=>{window.calls.push(path);return {total:0,catalogTotal:0,pots:[],players:[]};};
useRoomStore.setState({createRoom:async(settings)=>{window.settings=settings;return 'ZZZ999';}});
createRoot(document.getElementById('root')).render(<CreateRoomPage/>);
`);
const joinBundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import JoinPage from './src/app/join/page';
window.calls=[];
globalThis.fetch=async(url)=>{window.calls.push(String(url));return new Response('{}',{status:404});};
createRoot(document.getElementById('root')).render(<JoinPage/>);
`);
for (const width of [375, 1280]) {
  const { browser, page, errors } = await openPage(createBundle, { viewport: { width, height: 1000 } });
  try {
    await expect(page.getByTestId('player-database-section')).toContainText('PLAYER DATABASE');
    await expect(page.getByTestId('restore-toggle')).toHaveCount(0);
    await expect(page.getByTestId('restore-mode-note')).toHaveCount(0);
    await expect(page.getByTestId('restore-workflow')).toHaveCount(0);
    expect(await page.locator('body').innerText()).not.toMatch(/restore previous auction|restore existing teams|snapshot/i);
    // Normal creation fields stay visible and FC26 / FC27 remain selectable.
    await expect(page.locator('#starting-budget')).toBeVisible();
    await expect(page.locator('#min-squad-size')).toBeEnabled();
    await expect(page.locator('#max-squad-size')).toBeEnabled();
    await expect(page.getByTestId('player-database-fc26')).toBeEnabled();
    await expect(page.getByTestId('player-database-fc27')).toBeEnabled();
    await page.getByTestId('player-database-fc27').click();
    await expect(page.getByTestId('player-database-fc27')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('player-database-fc26').click();
    await expect(page.getByTestId('player-database-fc26')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /create room/i })).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}
{
  const { browser, page, errors } = await openPage(joinBundle, { viewport: { width: 390, height: 900 } });
  try {
    await page.getByLabel(/Auction Room Code/i).fill('ABC234');
    // Enough time for a (removed) room lookup to run; the form must stay the plain team-name join.
    await page.waitForTimeout(300);
    await expect(page.getByTestId('restore-team-picker')).toHaveCount(0);
    await expect(page.getByTestId('restore-my-team')).toHaveCount(0);
    await expect(page.getByLabel(/Your Franchise \/ Team Name/i)).toBeVisible();
    expect(await page.evaluate(() => window.calls.filter(c => /restore|\/rooms\/ABC234$/.test(c)))).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}
console.log('PASS: setup and join pages have no Restore Previous Auction State; creation and FC26/FC27 selection work.');
