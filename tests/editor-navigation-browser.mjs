import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await browser.newPage({viewport:{width:760,height:700}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false,softWrap:true}));
  window.webkit={messageHandlers:{mokune:{postMessage(){}}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=payload=>page.evaluate(payload=>window.mokune.receive(payload),payload);
 const action=action=>receive({type:'action',action});
 const command=commandID=>receive({type:'shortcutCommand',commandID});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const load=(raw,tabID='a')=>receive({type:'load',tabID,name:tabID+'.md',raw,hasPath:true,replace:true});
 const jump=(line,column=1)=>receive({type:'action',action:'navigateLine',line,column});
 const main=async()=>{const {selection}=await snap();return selection.ranges[selection.main];};
 const range=(anchor,head)=>({anchor,head});
 const search=page.getByRole('textbox',{name:'查找',exact:true});
 const closeSearch=page.getByRole('button',{name:'关闭查找',exact:true});
 const utility=page.locator('#utility-input');
 async function openFind(term){
  await action('find');
  await search.fill(term);
  await page.waitForFunction(()=>document.querySelector('.document-search-count')?.textContent.includes('/'));
 }

 const old='\ufeff第一行\r\n  中文  \n末尾';
 await load(old);
 await jump(2,4);
 await page.keyboard.press('Alt+Shift+ArrowDown');
 assert.equal((await snap()).raw,'\ufeff第一行\r\n  中文  \n  中文  \n末尾');
 assert.deepEqual(await main(),range(14,14));
 await action('undo');
 assert.equal((await snap()).raw,old);

 await action('goTo');
 await utility.fill('2:3');
 await page.getByRole('option',{name:/第 2 行 · 第 3 列/}).waitFor();
 await utility.press('Enter');
 assert.deepEqual(await main(),range(6,6));
 await action('goTo');
 await utility.fill('2');
 await page.getByRole('option',{name:/第 2 行 · 第 1 列/}).waitFor();
 await page.getByRole('option',{name:/跳转并选中整行/}).click();
 assert.deepEqual(await main(),range(4,10));
 await command('goToLineSelection');
 await utility.fill('9999');
 await page.getByRole('option',{name:/跳转并选中第 3 行/}).click();
 assert.deepEqual(await main(),range(11,13));
 assert.equal((await snap()).raw,old);
 await action('reading');
 await command('duplicateLinesDown');
 assert.equal((await snap()).raw,old);
 await action('reading');

 const long='  '+('可软换行的正文 abcdef '.repeat(30))+'尾部';
 await load('起始\r\n'+long+'\n末尾');
 const from=3,to=from+long.length;
 for(let pass=0;pass<2;pass++){
  await jump(2,125);
  await page.keyboard.press('Home');
  assert.deepEqual(await main(),range(from,from));
  await page.keyboard.press('Shift+End');
  assert.deepEqual(await main(),range(from,to));
  await page.keyboard.press('Meta+ArrowUp');
  assert.deepEqual(await main(),range(0,0));
  await page.keyboard.press('Meta+Shift+ArrowDown');
  assert.deepEqual(await main(),range(0,(await snap()).text.length));
  await action('source');
 }

 const searchable='针开头\n下一处针\n回到这里';
 await load(searchable);
 await jump(3,4);
 await page.keyboard.press('Shift+ArrowLeft');
 await page.keyboard.press('Shift+ArrowLeft');
 const original=(await snap()).selection;
 await openFind('针');
 await search.press('Enter');
 assert.notDeepEqual((await snap()).selection,original);
 await search.press('Escape');
 await search.waitFor({state:'hidden'});
 assert.deepEqual((await snap()).selection,original);

 await openFind('针');
 await page.getByRole('button',{name:'选中全部匹配',exact:true}).click();
 const explicit=(await snap()).selection;
 assert.equal(explicit.ranges.length,2);
 await page.keyboard.press('Escape');
 await search.waitFor({state:'hidden'});
 assert.deepEqual((await snap()).selection,explicit);

 await jump(3,2);
 const before=(await main()).head;
 await openFind('针');
 await page.getByRole('button',{name:'展开替换'}).click();
 await page.getByRole('textbox',{name:'替换',exact:true}).fill('target');
 await page.getByRole('button',{name:'全部替换',exact:true}).click();
 await closeSearch.click();
 assert.deepEqual(await main(),range(before+10,before+10));
 assert.equal((await snap()).raw,searchable.replaceAll('针','target'));
 await action('undo');
 assert.equal((await snap()).raw,searchable);

 await jump(3,3);
 const retained=(await snap()).selection;
 await openFind('针');
 await search.press('Enter');
 await load('别的标签','b');
 assert.equal(await search.isVisible(),false);
 await receive({type:'load',tabID:'a',name:'a.md',hasPath:true});
 await search.waitFor({state:'visible'});
 await closeSearch.click();
 assert.deepEqual((await snap()).selection,retained);

 const scoped='针外\n针一 针二\n针外';
 const scope=page.getByRole('checkbox',{name:'选区内查找',exact:true});
 const tally=page.locator('.document-search-count');
 const waitCount=n=>page.waitForFunction(n=>document.querySelector('.document-search-count').textContent.endsWith(` / ${n}`),n);
 async function openScoped(){
  await jump(2,1);await page.keyboard.press('Shift+End');
  const initial=(await snap()).selection;
  await openFind('针');
  await scope.check();await waitCount(2);
  return initial;
 }
 await load(scoped);
 const initial=await openScoped();
 assert.equal(await page.locator('.cm-searchMatch').count(),2);
 await search.press('Enter');assert.deepEqual(await main(),range(3,4));
 await search.press('F3');assert.deepEqual(await main(),range(6,7));
 await search.press('Shift+F3');assert.deepEqual(await main(),range(3,4));
 await scope.uncheck();await waitCount(4);
 await scope.check();await waitCount(2);
 await search.press('Escape');assert.deepEqual((await snap()).selection,initial);

 await action('find');await search.fill('针');await waitCount(4);
 assert.equal(await scope.isChecked(),false);
 await scope.check();await waitCount(2);
 await search.press('Meta+Shift+l');
 assert.deepEqual((await snap()).selection.ranges,[range(3,4),range(6,7)]);
 await closeSearch.click();
 assert.deepEqual((await snap()).selection.ranges,[range(3,4),range(6,7)]);

 await load(scoped);
 await openScoped();
 await page.getByRole('checkbox',{name:'正则表达式'}).check();
 await search.fill('针([一二])');await waitCount(2);
 const expand=page.getByRole('button',{name:'展开替换'});
 if(await expand.isVisible())await expand.click();
 await page.getByRole('textbox',{name:'替换',exact:true}).fill('改写$1');
 await search.press('Enter');
 await page.getByRole('button',{name:'替换',exact:true}).click();await waitCount(1);
 await page.getByRole('button',{name:'全部替换',exact:true}).click();
 await tally.getByText('没有匹配').waitFor();
 assert.equal((await snap()).raw,'针外\n改写一 改写二\n针外');
 await closeSearch.click();
 await action('undo');
 assert.match((await snap()).raw,/^针外\n.*\n针外$/);

 await load(scoped);
 await openScoped();
 await search.dispatchEvent('compositionstart');
 await search.fill('候选');
 await search.press('Escape');
 assert.equal(await search.isVisible(),true);
 assert.equal(await scope.isDisabled(),true);
 await search.fill('针');await search.dispatchEvent('compositionend');
 await page.locator('.document-search-panel[data-composing=false]').waitFor();await waitCount(2);
 await search.press('Escape');await search.waitFor({state:'hidden'});
 await jump(2,1);await action('find');
 assert.equal(await scope.isVisible(),false);
 await closeSearch.click();

 await load(scoped);
 await action('reading');
 await receive({type:'action',action:'navigateLine',line:2,column:1,length:5});
 await openFind('针');await scope.check();await waitCount(2);
 assert.equal(await page.locator('[data-replace-toggle]').isVisible(),false);
 await search.press('Enter');assert.deepEqual(await main(),range(3,4));
 assert.equal((await snap()).raw,scoped);
 await closeSearch.click();await action('reading');

 assert.deepEqual(errors,[]);
 console.log('Editor navigation browser passed: navigation, selection restore, scoped search/highlights, keyboard navigation, regex replacements and IME');
}finally{await browser.close();}
