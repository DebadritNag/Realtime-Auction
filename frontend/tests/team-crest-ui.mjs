/** Offline headless test of the shared TeamCrest team identity: crest ON with crest, ON without crest, OFF. */
import { expect } from '@playwright/test';
import { bundleEntry, openPage } from './ui-harness.mjs';

const bundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {TeamCrest,TeamMark,TeamIdentityContext} from './src/components/team/TeamCrest';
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
 <TeamIdentityContext.Provider value={[{id:'t1',...teams.owned},{id:'t2',...teams.none}]}>
  <div id="mark1"><TeamMark teamId="t1"/></div>
  <div id="mark2"><TeamMark teamName="Alpha FC"/></div>
  <div id="markx"><TeamMark teamId="nope"/></div>
 </TeamIdentityContext.Provider>
 <div id="broken"><TeamCrest team={{...base,crestEnabled:true,crest:{name:'Broken Crest',imagePath:'/missing.svg'}}} size="md"/></div>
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

  await expect(page.locator('#mark1 img')).toHaveAttribute('src', '/images/crest-01.svg');
  await expect(page.locator('#markx [data-testid=team-crest]')).toHaveAttribute('data-crest-state', 'placeholder');
  await expect(page.locator('#mark2 [data-testid=team-crest]')).toHaveCount(1);
  console.log('PASS: TeamMark resolves identity by id/name and shows the neutral shield for unknown teams under crest ON');
  await expect(page.locator('#broken [data-testid=team-crest]')).toContainText('Broken Crest');
  console.log('PASS: a failed owned crest image shows its name, not the generic shield');
  expect(errors.filter((e) => !/missing\.svg|404/.test(e))).toEqual([]);
} finally {
  await browser.close();
}
