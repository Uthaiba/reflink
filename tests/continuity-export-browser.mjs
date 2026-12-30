import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixture = [
  {milestone:'Hospital feedback sent', referral_count:5, small_cell_suppressed:false},
  {milestone:'PHC follow-up performed', referral_count:3, small_cell_suppressed:true},
];
const harness = `<div id="root"></div><script type="module">
    import React from 'react';
    import '/src/clinical-layout.css';
    import {createRoot} from 'react-dom/client';
    import Report from '/src/components/dashboards/PublicHealthIntelligence.jsx';
    createRoot(document.querySelector('#root')).render(React.createElement(Report));
  </script>`;
const server = await createServer({envFile:false, server:{host:'127.0.0.1',port:0},
  plugins:[{name:'local-report-fixture',enforce:'pre',configureServer(vite) {
    vite.middlewares.use('/fixture', async (_, res) => {
      res.setHeader('Content-Type','text/html');
      res.end(await vite.transformIndexHtml('/fixture',harness));
    });
  },transform(_,id){
    if(id.endsWith('/src/lib/supabase.js')) return `export const supabase={
      auth:{getUser:async()=>({data:{user:{id:'fixture'}}})},
      from:()=>({select:()=>({eq:()=>({single:async()=>({data:{role:'administrator'}})})})}),
      rpc:async(name,args)=>globalThis.figures && name==='get_admin_referral_volume'
        ? {data:[{referral_count:args.p_start_date.endsWith('-11-01')?globalThis.figures:20,
          small_cell_suppressed:args.p_start_date.endsWith('-09-01'),
          acknowledged_count:15,acknowledged_count_suppressed:false,
          arrival_confirmed_count:12,arrival_count_suppressed:false,
          assessment_completed_count:10,assessment_count_suppressed:false,
          referral_completed_count:5,completion_count_suppressed:false,
          chronology_anomaly_count:0,chronology_anomaly_suppressed:false}]}
        : globalThis.figures && name==='get_admin_referral_pathway_summary'
        ? {data:[15,5,3].map((count,i)=>({sending_facility_type:'PHC',receiving_facility_type:'Test '+i,
          referral_count:count,small_cell_suppressed:i===2}))}
        : globalThis.failContinuity && name==='get_admin_continuity_milestones'
        ? {error:{message:'Synthetic connection interruption'}}
        : ({data:name==='get_admin_continuity_milestones'?(globalThis.continuityRows ?? ${JSON.stringify(fixture)}):[]})
    }`;
  }}]});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  const page = await browser.newPage();
  const origin = server.resolvedUrls.local[0];
  await page.goto(origin+'fixture');
  await page.locator('#rphi-month').fill('2026-11');
  await page.getByRole('button',{name:'Generate report'}).click();
  await page.locator('#rphi-dataset').selectOption('continuity');
  const bars=page.locator('.aggregate-bars li');
  assert.deepEqual(await bars.locator('strong').allTextContents(),['5','Withheld / unavailable']);
  assert.equal(await bars.nth(1).locator('.aggregate-bar-track > span').count(),0);
  assert.deepEqual(await page.locator('tbody tr td:last-child').allTextContents(),['5','Suppressed / unavailable']);
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:/Download Continuity.*CSV/}).click();
  const csv=await readFile(await (await download).path(),'utf8');
  assert.deepEqual(csv.split('\r\n').slice(-2),['"Hospital feedback sent","5"','"PHC follow-up performed","Suppressed / unavailable"']);
  await page.getByText('View sources and full review draft', {exact:true}).click();
  const draft = await page.locator('.aggregate-draft pre').innerText();
  assert.ok(draft.includes('Hospital feedback sent: referral count = 5. [get_admin_continuity_milestones; row 1; field referral_count]'));
  assert.ok(!draft.includes('PHC follow-up performed'));
  assert.ok(draft.includes('1 count cells withheld or unavailable.'));
  const draftDownload = page.waitForEvent('download');
  await page.getByRole('button', {name:'Download draft for review'}).click();
  const downloadedDraft = await readFile(await (await draftDownload).path(), 'utf8');
  assert.equal(downloadedDraft, draft);
  await page.locator('#rphi-month').fill('2026-12');
  const exports = page.getByRole('button',{name:/^Download/});
  assert.equal(await exports.count(),0);
  await page.evaluate(()=>{globalThis.failContinuity=true;});
  await page.getByRole('button',{name:'Generate report'}).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await exports.count(),0);
  assert.equal(await page.locator('.aggregate-bars, .rphi-table').count(),0);
  await page.evaluate(()=>{globalThis.failContinuity=false;});
  await page.getByRole('button',{name:'Generate report'}).click();
  await page.getByRole('button',{name:'Download draft for review'}).waitFor();
  assert.ok((await page.locator('.aggregate-draft pre').textContent()).includes('2026-12-01 to 2026-12-31'));
  assert.equal(await page.getByRole('alert').count(),0);
  // Match the three outputs from the November staging calculation check.
  for (const counts of [[7, 5], [null, null], [0, 0]]) {
    const rows = fixture.map(({milestone}, index) => ({
      milestone, referral_count: counts[index], small_cell_suppressed: counts[index] === null,
    }));
    await page.reload();
    await page.evaluate(rows => { globalThis.continuityRows = rows; }, rows);
    await page.locator('#rphi-month').fill('2026-11');
    await page.getByRole('button', {name:'Generate report'}).click();
    await page.locator('#rphi-dataset').selectOption('continuity');
    await bars.first().waitFor();
    const cells = counts.map(n => n === null ? 'Suppressed / unavailable' : String(n));
    assert.deepEqual(await page.locator('tbody tr td:last-child').allTextContents(), cells);
    assert.deepEqual(await bars.locator('strong').allTextContents(),
      counts.map(n => n === null ? 'Withheld / unavailable' : String(n)));
    const pendingCsv = page.waitForEvent('download');
    await page.getByRole('button', {name:/Download Continuity.*CSV/}).click();
    const text = await readFile(await (await pendingCsv).path(), 'utf8');
    assert.deepEqual(text.split('\r\n').slice(-2), rows.map((row, i) => `"${row.milestone}","${cells[i]}"`));
    await page.getByText('View sources and full review draft', {exact:true}).click();
    const narrative = await page.locator('.aggregate-draft pre').innerText();
    for (const [i, row] of rows.entries()) {
      if (counts[i] === null) assert.ok(!narrative.includes(row.milestone));
      else assert.ok(narrative.includes(`${row.milestone}: referral count = ${counts[i]}. [get_admin_continuity_milestones; row ${i+1}; field referral_count]`));
    }
    const pendingDraft = page.waitForEvent('download');
    await page.getByRole('button', {name:'Download draft for review'}).click();
    assert.equal(await readFile(await (await pendingDraft).path(), 'utf8'), narrative);
  }
  await page.setViewportSize({width:375,height:812});
  await page.reload();
  await page.keyboard.press('Tab');
  const month = page.locator('#rphi-month');
  assert.ok(await month.evaluate(el => el === document.activeElement));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('2026');
  assert.match(await month.inputValue(), /^2026-\d{2}$/);
  async function tabTo(control) {
    for (let step = 0; step < 16; step++) {
      if (await control.evaluate(el => el === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    assert.fail('Report control could not be reached by tabbing');
  }
  await tabTo(page.getByRole('button',{name:'Generate report'}));
  await page.keyboard.press('Enter');
  const selector = page.locator('#rphi-dataset');
  await selector.waitFor();
  await tabTo(selector);
  await page.keyboard.press('c');
  assert.equal(await selector.inputValue(),'continuity');
  await tabTo(page.getByRole('button',{name:/Download Continuity.*CSV/}));
  const mobileCsv = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  assert.ok((await readFile(await (await mobileCsv).path(),'utf8')).includes('"Hospital feedback sent","5"'));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Report causes horizontal page overflow at 375 pixels');
  console.log('Continuity chart, table, CSV and both monthly draft views passed.');
  await page.clock.install();
  await page.reload();
  await page.evaluate(()=>{globalThis.figures=20;});
  await month.fill('2026-11');
  await page.getByRole('button',{name:'Generate report'}).click();
  const figures=page.locator('.report-figures');
  await figures.locator('circle').first().waitFor();
  assert.equal(await figures.locator('circle').count(),5);
  assert.equal(await figures.locator('line').count(),3);
  assert.equal(await figures.locator('.figure-track').count(),5);
  assert.ok(await figures.locator('.pathway-pie').evaluate(el=>getComputedStyle(el).backgroundImage.includes('conic-gradient') && el.offsetHeight>0));
  const shares=await figures.locator('article').nth(1).innerText();
  assert.ok(shares.includes('75.0%') && shares.includes('25.0%') && !shares.includes('Test 2'));
  for(const width of [375,1280]){
    await page.setViewportSize({width,height:812});
    assert.ok(await figures.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await page.evaluate(()=>{globalThis.figures=25;});
  await page.clock.fastForward(61000);
  await figures.locator('article').first().getByText('25',{exact:true}).waitFor({timeout:5000});
  console.log('Populated charts, protected gaps, responsive widths and live refresh passed.');
} finally {await browser?.close(); await server.close();}
