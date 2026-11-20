// Prototype checks only; no product/API coverage.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const require=createRequire(path.join(process.argv[2]||root,'package.json'));
const {chromium}=require('@playwright/test');
const out=path.join(root,'docs/design/screens/C05-evidence');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true});
let checks=0;const errors=[];
try{
for(const width of [360,768,1280]){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.join(root,'docs/design/screens/C05-demo.html')).href);
 const overflow=async()=>{assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`overflow ${width}`);assert.equal(await page.locator('h1').count(),1);checks+=2};
 for(const screen of ['list','detail','form','board']){
  await page.locator('#screen').selectOption(screen);
  for(const state of ['data','loading','empty','filtered','error','denied','unavailable','no_modules','missing','offline','session','duplicate','reference_unavailable','pick_denied','choice_gone','left','undo_blocked']){
   await page.locator('#state').selectOption(state);await overflow();
  }
 }
 await page.locator('#state').selectOption('data');await page.locator('#screen').selectOption('list');
 await page.locator('#search').fill('nguyen');await page.waitForFunction(()=>document.querySelectorAll('.record').length===1);checks++;
 assert(!page.url().includes('nguyen'));checks++;
 await page.locator('[data-open="1"]').click();assert.equal(await page.locator('.record').count(),2);await page.locator('[data-action="relatedMore"]').click();assert.equal(await page.locator('.record').count(),27);checks+=2;await page.locator('[data-action="back"]').click();assert.equal(await page.locator('#search').inputValue(),'nguyen');checks++;
 await page.locator('[data-action="clear"]').click();assert.equal(await page.locator('.record').count(),25);await page.locator('[data-action="more"]').click();assert.equal(await page.locator('.record').count(),32);checks+=2;
 if(width===360)await page.screenshot({path:path.join(out,'list-360.png'),fullPage:true});
 for(const action of ['personFilter','linkFilter']){
  const opener=page.locator(`[data-action="${action}"]`);await opener.focus();await page.keyboard.press('Enter');
  await page.locator('[data-choice]').first().focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('#picker').evaluate(el=>el.open),false);
  assert(await page.locator(`[data-action="${action}"]`).evaluate(el=>el===document.activeElement));checks+=2;
  await page.locator('[data-action="clear"]').click();
 }
 await page.locator('[data-action="create"]').click();await page.locator('#save').click();assert.equal(await page.locator('input[name=name]').evaluate(el=>el===document.activeElement),true);checks++;
 await page.locator('input[name=name]').fill('Đỗ Thị Thuỳ');await page.locator('input[name=email]').fill('thuy@example.invalid');
 await page.locator('[data-action="pickPerson"]').click();assert(await page.locator('#pickSearch').evaluate(el=>el===document.activeElement));await overflow();checks++;
 if(width===360)await page.screenshot({path:path.join(out,'picker-360.png'),fullPage:false});
 await page.keyboard.press('Escape');assert(await page.locator('[data-action="pickPerson"]').evaluate(el=>el===document.activeElement));checks++;await page.locator('[data-action="pickPerson"]').click();await page.locator('[data-choice="Nguyễn Thị Lan"]').click();assert.equal(await page.locator('#picker').evaluate(el=>el.open),false);checks++;
 await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('h1')?.textContent==='Đỗ Thị Thuỳ');assert.equal(await page.locator('#toast').isVisible(),true);checks++;
 await page.locator('[data-action="undo"]').click();await page.locator('[data-action="closeToast"]').click();
 await page.locator('#screen').selectOption('form');await page.locator('#state').selectOption('duplicate');await page.locator('#save').click();assert(await page.locator('[data-error=phone] button').isVisible());checks++;
 await page.locator('#state').selectOption('reference_unavailable');await page.locator('#save').click();assert.equal(await page.locator('[data-error=phone] button').count(),0);checks++;
 await page.locator('#state').selectOption('offline');const original=await page.locator('input[name=name]').inputValue();await page.locator('#save').click();assert(await page.locator('#saveError').isVisible());assert.equal(await page.locator('input[name=name]').inputValue(),original);checks+=2;
 if(width===360)await page.screenshot({path:path.join(out,'form-error-360.png'),fullPage:true});
 // Issue #145: record chip (KP12) and picker pointing (KO11).
 await page.locator('#state').selectOption('data');await page.locator('#screen').selectOption('detail');
 const hit=page.locator('.chip-hit');assert.equal(await hit.count(),1);assert.equal(await hit.getAttribute('aria-label'),'Mở bản ghi Nguyễn Thị Lan');assert((await hit.boundingBox()).height>=43.9);checks+=3;
 assert.equal(await page.locator('dd .chip-mark.member').count(),1);checks++;
 if(width===360)await page.screenshot({path:path.join(out,'detail-chip-360.png'),fullPage:true});
 await page.locator('#state').selectOption('pick_denied');assert.equal(await page.locator('.chip-hit').count(),0);checks++;
 await page.locator('#state').selectOption('data');await page.locator('#screen').selectOption('form');
 await page.locator('[data-action="pickPerson"]').click();assert.equal(await page.locator('#pickSearch').getAttribute('aria-activedescendant'),'opt-0');
 await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');assert.equal(await page.locator('#personChoice').getAttribute('data-value'),'Trần Minh Quân');assert(await page.locator('#personChoice .chip').isVisible());checks+=3;
 await page.locator('#state').selectOption('data');await page.locator('#screen').selectOption('board');assert.equal(await page.locator('[data-drop="0"] article').count(),20);await page.locator('[data-action="columnMore0"]').click();assert.equal(await page.locator('[data-drop="0"] article').count(),24);checks+=2;await page.locator('[data-move="1"]').focus();await page.keyboard.press('Enter');await page.locator('[data-choice="1"]').focus();await page.keyboard.press('Enter');assert(await page.locator('[data-drop="1"] [data-drag="1"]').isVisible());assert(await page.locator('[data-move="1"]').evaluate(el=>el===document.activeElement));checks+=2;
 await page.locator('[data-action="undo"]').click();await page.locator('[data-action="closeToast"]').click();assert(await page.locator('[data-drop="0"] [data-drag="1"]').isVisible());checks++;
 await page.locator('#role').selectOption('reader');assert.equal(await page.locator('[data-move]').count(),0);assert.equal(await page.locator('[draggable=true]').count(),0);checks+=2;
 await page.locator('#role').selectOption('owner');await page.locator('#theme').selectOption('dark');await overflow();
 if(width===1280)await page.screenshot({path:path.join(out,'board-dark-1280.png'),fullPage:true});
 assert.equal(await page.locator('body').evaluate(el=>/admin\.[a-z_]+/.test(el.innerText)),false);checks++;
 const small=await page.locator('button:visible,input:visible,select:visible').evaluateAll(els=>els.filter(e=>{const r=e.getBoundingClientRect();return r.width<43.9||r.height<43.9}).map(e=>e.textContent?.slice(0,30)||e.id));assert.deepEqual(small,[]);checks++;
 await page.close();
}
assert.deepEqual(errors,[]);checks++;
await fs.writeFile(path.join(out,'summary.json'),JSON.stringify({result:'PASS',checks,widths:[360,768,1280],screens:['list','detail','form','picker','board','chip'],pageErrors:errors},null,2)+'\n');
console.log(JSON.stringify({result:'PASS',checks,evidence:out}));
}finally{await browser.close()}
