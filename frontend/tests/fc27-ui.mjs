/** Offline browser test for the FC27 database UI: setup selection and payload, GK vs outfield attributes in every FC27 view, FC26 cards unchanged. */
import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { bundleEntry, openPage, noHorizontalScroll } from './ui-harness.mjs';

const fixtures = `
const outfield={id:'fc27:232580',name:'Gabriel',ovr:89,position:'DEF',subPosition:'CB',club:'Arsenal',nationality:'Brazil',flagEmoji:'',age:27,preferredFoot:'Left',basePrice:5,
 stats:{pac:64,sho:46,pas:58,dri:65,def:90,phy:84},pot:'CB',status:'live',database:'FC27',attributeSet:'OUTFIELD',sourceId:'232580',positions:['CB'],skillMoves:2,weakFoot:2};
const gk={id:'fc27:192119',name:'Courtois',ovr:90,position:'GK',subPosition:'GK',club:'Real Madrid',nationality:'Belgium',flagEmoji:'',age:34,preferredFoot:'Left',basePrice:5,
 stats:{pac:null,sho:null,pas:null,dri:null,def:null,phy:null},pot:'GK',status:'live',database:'FC27',attributeSet:'GK',sourceId:'192119',positions:['GK'],gkStats:{div:87,han:89,kic:78,ref:90,spd:47,pos:90}};
const gkMissing={...gk,id:'fc27:1',name:'Partial Keeper',gkStats:{div:80,han:81,kic:70,ref:82,pos:83}};
const fc26={id:'202126',name:'Kane',ovr:90,position:'ATT',subPosition:'ST',club:'Bayern',nationality:'England',flagEmoji:'',age:31,preferredFoot:'Right',basePrice:5,
 stats:{pac:68,sho:92,pas:80,dri:80,def:44,phy:83},pot:'ATT',status:'live'};
const fc26gk={...gk,id:'193080',name:'De Gea',database:undefined,attributeSet:undefined,gkStats:undefined,sourceId:undefined,stats:{pac:51,sho:30,pas:45,dri:45,def:20,phy:60}};
`;

const cardsBundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {PlayerAuctionCard} from './src/components/auction/PlayerAuctionCard';
import {Fc27PlayerCard} from './src/components/fc27/Fc27PlayerCard';
import {RetentionPlayerCard} from './src/components/retention/RetentionPlayerCard';
import {mapPlayer} from './src/services/contract';
import {attributeRows,radarAxes} from './src/lib/player-attributes';
${fixtures}
const dto=(p)=>({id:p.id,name:p.name,position:p.position,subPosition:p.subPosition,ovr:p.ovr,stats:p.position==='GK'?{}:{pac:64,sho:46,pas:58,dri:65,def:90,phy:84},basePriceCr:5,potId:p.pot,status:'ACTIVE',round:0,club:p.club,
 database:'FC27',attributeSet:p.attributeSet,gkStats:p.gkStats,sourceId:p.sourceId});
const state={soldPlayers:[],teams:[]};
const mappedGk=mapPlayer(dto(gk),state),mappedOut=mapPlayer(dto(outfield),state);
window.mapped={gkStats:mappedGk.gkStats,gkOutStats:mappedGk.stats,gkSet:mappedGk.attributeSet,outSet:mappedOut.attributeSet,outStats:mappedOut.stats,outHasGk:'gkStats' in mappedOut,db:mappedGk.database};
window.rows={gk:attributeRows(gk).map(r=>r.label+'='+r.value),out:attributeRows(outfield).map(r=>r.label+'='+r.value),part:attributeRows(gkMissing).map(r=>r.label+'='+r.value),radarGk:radarAxes(gk).map(a=>a.label)};
const retDto={...dto(gk),retentionPriceCr:15,retainedByTeamId:null};
const Box=({id,children})=><div id={id} style={{margin:8,width:420}}>{children}</div>;
createRoot(document.getElementById('root')).render(<main style={{padding:12,display:'flex',flexWrap:'wrap'}}>
 <Box id="live-out"><PlayerAuctionCard player={outfield} variant="auction"/></Box>
 <Box id="live-gk"><PlayerAuctionCard player={gk} variant="auction"/></Box>
 <Box id="full-gk"><PlayerAuctionCard player={gk}/></Box>
 <Box id="full-out"><PlayerAuctionCard player={outfield}/></Box>
 <Box id="missing"><Fc27PlayerCard player={gkMissing} variant="full"/></Box>
 <Box id="compact-gk"><Fc27PlayerCard player={gk} variant="compact"/></Box>
 <Box id="compact-out"><Fc27PlayerCard player={outfield} variant="compact"/></Box>
 <Box id="slot-gk"><Fc27PlayerCard player={gk} variant="slot"/></Box>
 <Box id="retention-gk"><ul><RetentionPlayerCard player={retDto} state="available" disabledReason={null} onRetain={()=>{}}/></ul></Box>
 <Box id="fc26-live"><PlayerAuctionCard player={fc26} variant="auction"/></Box>
 <Box id="fc26-gk-live"><PlayerAuctionCard player={fc26gk} variant="auction"/></Box>
 <Box id="fc26-full"><PlayerAuctionCard player={fc26}/></Box>
 <Box id="empty"><PlayerAuctionCard player={null} variant="auction"/></Box>
</main>);
`);

const OUT = ['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'];
const GK = ['DIV', 'HAN', 'KIC', 'REF', 'SPD', 'POS'];
const labelsIn = async (loc) => (await loc.locator('[data-stat]').evaluateAll(els => els.map(e => e.getAttribute('data-stat'))));
const valueOf = async (loc, label) => (await loc.locator(`[data-stat="${label}"]`).first().innerText()).split('\n').find(t => t.trim() && !/^[A-Z]{3}$/.test(t.trim()))?.trim();

for (const width of [375, 768, 1280]) {
  const { browser, page, errors } = await openPage(cardsBundle, { viewport: { width, height: 1000 } });
  try {
    // Mapper: GK stats are never defaulted to 0 and never routed through the outfield mapping.
    const mapped = await page.evaluate(() => window.mapped);
    expect(mapped.gkSet).toBe('GK');
    expect(mapped.outSet).toBe('OUTFIELD');
    expect(mapped.db).toBe('FC27');
    expect(mapped.gkStats).toEqual({ div: 87, han: 89, kic: 78, ref: 90, spd: 47, pos: 90 });
    expect(Object.values(mapped.gkOutStats).every(v => v === null)).toBe(true);
    expect(mapped.outStats).toEqual({ pac: 64, sho: 46, pas: 58, dri: 65, def: 90, phy: 84 });
    expect(mapped.outHasGk).toBe(false);
    const rows = await page.evaluate(() => window.rows);
    expect(rows.gk).toEqual(['DIV=87', 'HAN=89', 'KIC=78', 'REF=90', 'SPD=47', 'POS=90']);
    expect(rows.out).toEqual(['PAC=64', 'SHO=46', 'PAS=58', 'DRI=65', 'DEF=90', 'PHY=84']);
    expect(rows.part).toEqual(['DIV=80', 'HAN=81', 'KIC=70', 'REF=82', 'SPD=null', 'POS=83']);
    expect(rows.radarGk).toEqual(GK);

    // FC27 cards: outfield shows PAC..PHY only, goalkeepers show DIV..POS only, in every variant.
    for (const [id, expected, forbidden] of [
      ['live-out', OUT, GK], ['full-out', OUT, GK], ['compact-out', OUT, GK],
      ['live-gk', GK, OUT], ['full-gk', GK, OUT], ['compact-gk', GK, OUT], ['retention-gk', GK, OUT], ['missing', GK, OUT],
    ]) {
      const box = page.locator('#' + id);
      const labels = await labelsIn(box);
      expect(labels, id).toEqual(expected);
      for (const f of forbidden) expect(labels, id + ' must not show ' + f).not.toContain(f);
      await expect(box.getByTestId('fc27-stats').first()).toHaveAttribute('data-attribute-set', expected === GK ? 'GK' : 'OUTFIELD');
    }
    await expect(page.locator('#live-gk').getByTestId('fc27-gk-marker').first()).toBeVisible();
    await expect(page.locator('#live-gk')).toContainText('GOALKEEPER');
    await expect(page.locator('#live-out').getByTestId('fc27-gk-marker')).toHaveCount(0);
    expect(await valueOf(page.locator('#live-gk'), 'DIV')).toBe('87');
    expect(await valueOf(page.locator('#live-gk'), 'SPD')).toBe('47');
    expect(await valueOf(page.locator('#live-out'), 'DEF')).toBe('90');
    // Missing dataset value renders "-", never 0.
    expect(await valueOf(page.locator('#missing'), 'SPD')).toBe('-');
    // Card content: image, name, OVR, position, club, nationality, base price.
    const live = page.locator('#live-out');
    for (const text of ['Gabriel', '89', 'CB', 'Arsenal', 'Brazil', '₹5 Cr']) await expect(live).toContainText(text);
    await expect(live.locator('img')).toHaveAttribute('src', '/images/players/fc27/232580.webp');
    await expect(page.locator('#live-gk img')).toHaveAttribute('src', '/images/players/fc27/192119.webp');
    await expect(page.locator('#slot-gk')).toContainText('GK');
    await expect(page.locator('#slot-gk img')).toHaveAttribute('src', '/images/players/fc27/192119.webp');

    // FC26 cards are unchanged: old card markup, outfield stat keys, no FC27 card.
    await expect(page.locator('#fc26-live .live-player-card')).toHaveCount(1);
    await expect(page.locator('#fc26-live').getByTestId('fc27-card')).toHaveCount(0);
    expect(await page.locator('#fc26-live .live-player-stats dt').allInnerTexts()).toEqual(OUT);
    expect(await page.locator('#fc26-gk-live .live-player-stats dt').allInnerTexts()).toEqual(OUT);
    await expect(page.locator('#fc26-live img')).toHaveAttribute('src', '/images/players/202126.webp');
    await expect(page.locator('#fc26-full')).toContainText('PAC');
    await expect(page.locator('#fc26-full').getByTestId('fc27-card')).toHaveCount(0);
    await expect(page.locator('#empty')).toContainText('Waiting for the next player');
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}

// Setup page: PLAYER DATABASE selector, FC 27 selectable, payload carries FC27, FC26 behaviour kept.
const createBundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import CreateRoomPage from './src/app/create/page';
import {useRoomStore} from './src/stores/room.store';
import {fc27Service} from './src/services/fc27.service';
import {fc26Service} from './src/services/fc26.service';
import {api} from './src/services/api';
import {settingsToDTO,mapSettings} from './src/services/contract';
window.calls=[];
fc27Service.status=async(min)=>{window.calls.push('fc27 status '+min);return {total:169,goalkeepers:18,byPot:{GK:18,CB:25,FB:21,MID:65,ATT:40},byPrice:{'1':29,'3':123,'5':17},minSquadSize:min??11,maxTeamsForMinSquad:Math.floor(169/(min??11)),pricing:{lowMaxOvr:83,midMaxOvr:88},lastImport:null};};
fc26Service.status=async()=>({total:233,underdogs:5,byPot:{},topRatingThreshold:90,lastImport:null});
api.get=async(path)=>{window.calls.push('get '+path);return {total:2,catalogTotal:2,pots:['GK','CB'],players:[
 {id:'fc27:192119',name:'Courtois',position:'GK',ovr:90,stats:{},basePriceCr:5,potId:'GK',club:'Real Madrid',database:'FC27',attributeSet:'GK',gkStats:{div:87,han:89,kic:78,ref:90,spd:47,pos:90}},
 {id:'fc27:232580',name:'Gabriel',position:'DEF',ovr:89,stats:{pac:64,sho:46,pas:58,dri:65,def:90,phy:84},basePriceCr:5,potId:'CB',club:'Arsenal',database:'FC27',attributeSet:'OUTFIELD'}]};};
useRoomStore.setState({createRoom:async(settings)=>{window.settings=settings;window.dto=settingsToDTO(settings);window.back=mapSettings({...window.dto,playerPoolSource:window.dto.playerPoolSource},'x').playerPoolSource;return 'ZZZ999';}});
createRoot(document.getElementById('root')).render(<CreateRoomPage/>);
`);
for (const width of [375, 768, 1280]) {
  const { browser, page, errors } = await openPage(createBundle, { viewport: { width, height: 1000 } });
  try {
    const section = page.getByTestId('player-database-section');
    await expect(section).toContainText('PLAYER DATABASE');
    const fc26 = page.getByTestId('player-database-fc26');
    const fc27 = page.getByTestId('player-database-fc27');
    await expect(fc26).toHaveAttribute('aria-pressed', 'false');
    await expect(fc27).toHaveAttribute('aria-pressed', 'false');
    await expect(fc27).toContainText('FC 27');
    await expect(fc27).toBeEnabled();
    await fc27.click();
    await expect(fc27).toHaveAttribute('aria-pressed', 'true');
    await expect(fc26).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('fc27-total')).toHaveText('169');
    await expect(page.getByTestId('source-fc27-note')).toBeVisible();
    // 6 teams x min squad 11 = 66 <= 169: no warning. Raise the squad size to force the small-pool warning.
    await expect(page.getByTestId('fc27-pool-warning')).toHaveCount(0);
    // Min base price is fixed for FC27.
    await expect(page.locator('#base-price, input[type=number][step="0.5"]').last()).toBeDisabled();
    // Catalog preview lists FC27 attributes: GK row shows GK labels, outfield row outfield labels.
    await page.getByText(/Player catalog/).click();
    await expect(page.locator('details tbody tr')).toHaveCount(2);
    const rowLabels = await page.locator('details tbody tr').evaluateAll(rows => rows.map(r => [...r.querySelectorAll('[data-stat]')].map(e => e.getAttribute('data-stat'))));
    expect(rowLabels).toEqual([GK, OUT]);
    expect(await page.evaluate(() => window.calls.some(c => c === 'get /players?source=FC27'))).toBe(true);
    // Submit: the payload carries FC27.
    await page.getByRole('button', { name: /create/i }).last().click();
    await expect.poll(() => page.evaluate(() => window.settings?.playerPoolSource)).toBe('fc27');
    expect(await page.evaluate(() => window.dto.playerPoolSource)).toBe('FC27');
    expect(await page.evaluate(() => window.dto.minimumBasePriceCr)).toBe(1);
    expect(await page.evaluate(() => window.back)).toBe('fc27');
    // Switching back to FC 26 restores the FC26 source and options.
    await fc26.click();
    await expect(fc26).toHaveAttribute('aria-pressed', 'true');
    await expect(fc27).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('source-fc27-note')).toHaveCount(0);
    await expect(page.getByTestId('fc27-panel')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /FC26 Database/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}

// Small-pool warning on the setup page.
{
  const { browser, page } = await openPage(createBundle);
  try {
    await page.getByTestId('player-database-fc27').click();
    await expect(page.getByTestId('fc27-total')).toHaveText('169');
    await page.locator('input[type=number]').first().waitFor();
    // 16 teams x 11 = 176 > 169 and 16 <= 18 goalkeepers.
    const teams = page.locator('input[type=number]').first();
    await teams.fill('16');
    await expect(page.getByTestId('fc27-pool-warning')).toContainText('176');
  } finally { await browser.close(); }
}

// Team PDF: goalkeepers print DIV HAN KIC REF SPD POS, outfield players PAC SHO PAS DRI DEF PHY.
const pdfBundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {generateTeamPdf} from './src/lib/pdf';
${fixtures}
const team={id:'t',name:'Alpha FC',shortName:'AF',logo:'AF',accentColor:'#0f0',managerId:'u',managerUsername:'m',budgetTotal:200,budgetSpent:10,budgetRemaining:190,squadCount:2,squad:[{...outfield,soldPrice:5},{...gk,soldPrice:5}],positions:{gk:1,def:1,mid:0,att:0,total:2},ready:true,connected:true};
createRoot(document.getElementById('root')).render(<button id="go" onClick={()=>{void generateTeamPdf({auctionName:'A',roomCode:'ABC234',team})}}>pdf</button>);
`);
{
  const { browser, page } = await openPage(pdfBundle);
  try {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#go').click()]);
    const text = readFileSync(await download.path(), 'latin1');
    if (process.env.FC27_DEBUG_PDF) console.log((text.match(/\([^)]{1,12}\) Tj/g) ?? []).join(' | '));
    for (const label of GK) expect(text, 'PDF has ' + label).toContain('(' + label + ')');
    for (const label of OUT) expect(text, 'PDF has ' + label).toContain('(' + label + ')');
    expect(text).toContain('(87)');
  } finally { await browser.close(); }
}
const squadBundle = await bundleEntry(`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {ManagerSquad} from './src/components/manager-mode/ManagerSquad';
const mk=(id,name,position,category,extra)=>({id,name,overall:90,position,category,club:'C',nationality:'N',stats:{},metadata:{},currentTeamId:'a',source:'AUCTION_SQUAD',ownershipStatus:'OWNED',availability:'SIGNED',acquisitionType:'AUCTION',acquisitionPriceUnits:5,secondaryPositions:'',...extra});
const players=[mk('fc27:1','Keeper One','GK','GK',{database:'FC27',attributeSet:'GK',gkStats:{div:87,han:89,kic:78,ref:90,spd:47,pos:90}}),
 mk('fc27:2','Out One','CB','DEF',{database:'FC27',attributeSet:'OUTFIELD',stats:{pace:64,shooting:46,passing:58,dribbling:65,defending:90,physical:84}}),
 mk('3','Old Keeper','GK','GK',{stats:{pace:50,shooting:30,passing:45,dribbling:45,defending:20,physical:60}})];
const state={myTeamId:'a',id:'t',name:'T',modeStatus:'ACTIVE',status:'ACTIVE',teams:[{id:'a',name:'Alpha FC',managerUsername:'m',transferBudgetUnits:100}],players,squadData:{sheets:[],lineups:[],contracts:[]},playerStats:{},seasonData:{currentSeasonId:'s',seasons:[{id:'s',number:1,status:'ACTIVE',finalStandings:[]}]}};
createRoot(document.getElementById('root')).render(<ManagerSquad state={state as any} action={async()=>{}} busy={false}/>);
`);
{
  const { browser, page, errors } = await openPage(squadBundle);
  try {
    const card = n => page.locator('article', { hasText: n });
    const labels = async n => card(n).locator('[data-stat]').evaluateAll(els => els.map(e => e.getAttribute('data-stat')));
    expect(await labels('Keeper One')).toEqual(GK);
    expect(await labels('Out One')).toEqual(OUT);
    await expect(card('Keeper One')).not.toContainText('PAC');
    await expect(card('Old Keeper')).toContainText('PAC');
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}console.log('PASS: fc27-ui');
