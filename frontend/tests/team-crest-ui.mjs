/** Offline headless test of the shared TeamCrest team identity: crest ON with crest, ON without crest, OFF. */
import { expect } from '@playwright/test';
import { bundleEntry, openPage } from './ui-harness.mjs';

const bundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {TeamCrest} from './src/components/team/TeamCrest';
import {CurrentBid} from './src/components/auction/CurrentBid';
const own={name:'Northgate',imagePath:'/images/crest-01.svg'};
const base={logo:'\\u26A1',name:'Alpha FC'};
const teams={
 owned:{...base,crestEnabled:true,crest:own},
 none:{...base,crestEnabled:true,crest:null},
 off:{...base},
};
createRoot(document.getElementById('root')).render(<main style={{padding:16}}>
 <div id="owned"><TeamCrest team={teams.owned} size="md"/></div>
 <div id="none"><TeamCrest team={teams.none} size="md"/></div>
 <div id="off"><TeamCrest team={teams.off} size="md"/></div>
 <div id="offurl"><TeamCrest team={{...base,logo:'/images/logo.svg'}} size="md"/></div>
</main>);
`);

const { browser, page, errors } = await openPage(bundle);
try {
  const owned = page.locator('#owned [data-testid=team-crest]');
  await expect(owned).toHaveAttribute('data-crest-state', 'owned');
  await expect(owned.locator('img')).toHaveAttribute('src', '/images/crest-01.svg');
  expect(await owned.innerText()).not.toContain('\u26A1');
  console.log('PASS: crest ON with crest shows the purchased crest, not the icon');

  const none = page.locator('#none [data-testid=team-crest]');
  await expect(none).toHaveAttribute('data-crest-state', 'placeholder');
  expect(await none.innerText()).not.toContain('\u26A1');
  await expect(none.locator('img')).toHaveCount(0);
  console.log('PASS: crest ON without crest shows the neutral placeholder, never the icon');

  const off = page.locator('#off [data-testid=team-crest]');
  await expect(off).toHaveAttribute('data-crest-state', 'icon');
  expect(await off.innerText()).toContain('\u26A1');
  await expect(page.locator('#offurl [data-testid=team-crest] img')).toHaveAttribute('src', '/images/logo.svg');
  console.log('PASS: crest OFF keeps the Join Team icon unchanged');

  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
