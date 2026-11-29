// Optional development tooling only. No website runtime dependency.
// PLAYWRIGHT_MODULE may point to a local playwright-core index.mjs.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({reducedMotion:'reduce'});
const page=await context.newPage();
const root=resolve(new URL('..',import.meta.url).pathname);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
let broken=false, hostile=false, missing=false;
await context.route('https://notebook.test/invitation/**',async route=>{
 const file=decodeURIComponent(new URL(route.request().url()).pathname.slice('/invitation/'.length)) || 'index.html';
 if(broken && file==='data/cafes.json')return route.fulfill({body:'{bad json',contentType:'application/json'});
 if(hostile && file==='data/restaurants.json')return route.fulfill({body:JSON.stringify([{id:'safe',name:"Cat's <img src=x onerror=alert(1)>",image:missing?'./assets/missing.png':null},{id:'other',name:'Other sample'}]),contentType:'application/json'});
 const path=resolve(root,file);if(!path.startsWith(root+'/'))return route.fulfill({status:404});
 try{const body=await readFile(path);await route.fulfill({body,contentType:({'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json'})[extname(file)]||'application/octet-stream'});}catch{await route.fulfill({status:404,body:'Missing'});}
});
async function fresh(){await page.goto('https://notebook.test/invitation/');await page.waitForFunction(()=>!document.getElementById('start').disabled);}
async function run(i){await page.locator(`#cell-${i} .run`).click();await page.locator(`#cell-${i} .output-row`).waitFor();}
async function finish(){for(let i=0;i<3;i++){await page.locator(`#cell-${i} input`).first().check();await run(i);}const min=await page.locator('#cell-3 input').getAttribute('min');await page.locator('#cell-3 input').fill(min);await run(3);}
try{
 await fresh();assert.equal(await page.locator('#progress').textContent(),'0 / 4 cells completed');assert.equal(await page.locator('.cell:visible').count(),0);
 await page.locator('#postpone').click();assert.equal(await page.locator('#postpone-note').isVisible(),true);await page.locator('#return').click();
 await page.locator('#start').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#cell-0').isVisible(),true);assert.equal(await page.locator('#cell-1').isVisible(),false);assert.equal(await page.locator('#cell-0 .run').isDisabled(),true);
 await finish();assert.equal(await page.locator('#result tbody td').count(),5);assert.equal(await page.locator('#progress').textContent(),'4 / 4 cells completed');
 await page.getByRole('button',{name:"It's a date ♡",exact:true}).click();await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('blocked');}}}));await page.locator('#copy-plan').click();assert.match(await page.locator('#plan-text').inputValue(),/Restaurant: Sample restaurant/);
 for(const width of [320,375,390,768,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Overflow at ${width}`);}
 await page.locator('#cell-0 input').nth(1).check();assert.equal(await page.locator('#result').isVisible(),false);assert.equal(await page.locator('#cell-1').isVisible(),false);assert.equal(await page.locator('#progress').textContent(),'0 / 4 cells completed');await run(0);assert.equal(await page.locator('#cell-1 input').first().isChecked(),true);await run(1);await run(2);
 await page.locator('#cell-3 input').fill('2020-01-01');assert.equal(await page.locator('#cell-3 .run').isDisabled(),true);
 await page.locator('#cell-0 input').first().check();await page.locator('#cell-0 .run').click();page.once('dialog',d=>d.accept());await page.locator('#restart').click();await page.waitForTimeout(700);assert.equal(await page.locator('.output-row:visible').count(),0);assert.equal(await page.locator('#progress').textContent(),'0 / 4 cells completed');
 broken=true;await page.reload();await page.locator('#load-error').waitFor();broken=false;await page.locator('#retry').click();await page.waitForFunction(()=>!document.getElementById('start').disabled);
 hostile=true;missing=true;await fresh();await page.locator('#start').click();await page.locator('#cell-0 input').first().check();assert.match(await page.locator('#cell-0 pre').textContent(),/Cat''s <img/);assert.equal(await page.locator('#cell-0 pre img').count(),0);await page.locator('.image-fallback').waitFor();
 assert.deepEqual(errors,[]);console.log('Browser acceptance checks passed: flow, editing, reset race, dates, copy fallback, errors, unsafe strings, missing image, subpath, responsive widths.');
}finally{await browser.close();}
