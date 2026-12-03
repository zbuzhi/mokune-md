import {createTestPage} from './browser-page.mjs';
import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
try{
 const page=await createTestPage(browser,{viewport:{width:1280,height:950}}),errors=[],checks=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));window.__messages=[];window.__docs={a:{tabID:'a',raw:'\ufeff# 文稿 A\r\n\r\n原文 A  \n',name:'A.md',documentKey:'/demo/A.md',hasPath:true},b:{tabID:'b',raw:'# 文稿 B\n\n原文 B\n',name:'B.md',documentKey:'/demo/B.md',hasPath:true}};window.webkit={messageHandlers:{mokune:{postMessage:m=>{window.__messages.push(m);if(m.command==='switchTab')setTimeout(()=>{window.mokune.receive({type:'load',...window.__docs[m.id]});window.mokune.receive({type:'tabs',active:m.id,items:Object.values(window.__docs).map(d=>({id:d.tabID,name:d.name,path:d.documentKey,dirty:false}))});},5);if(m.command==='closeTab')window.mokune.receive({type:'action',action:'closeCancelled'});}}}};});
 await page.goto('http://127.0.0.1:4173/dist/web/');await page.waitForFunction(()=>window.mokune);const action=action=>page.evaluate(action=>window.mokune.receive({type:'action',action}),action),snap=()=>page.evaluate(()=>window.mokune.snapshot());
 await page.evaluate(()=>{window.mokune.receive({type:'load',...window.__docs.a,replace:true});window.mokune.receive({type:'tabs',active:'a',items:[{id:'a',name:'A.md',dirty:false}]});});
 await page.locator('.cm-content').click();await page.keyboard.press('Meta+ArrowDown');await page.keyboard.insertText('中文 A 😀');const editedA=await snap();
 await page.evaluate(()=>{window.mokune.receive({type:'load',...window.__docs.b});window.mokune.receive({type:'tabs',active:'b',items:Object.values(window.__docs).map(d=>({id:d.tabID,name:d.name,dirty:d.tabID==='a'}))});});
 await page.locator('.cm-content').click();await page.keyboard.press('Meta+ArrowDown');await page.keyboard.insertText('B 独立');const editedB=await snap();
 await page.getByRole('tab',{name:/A.md/}).click();await page.waitForFunction(()=>document.querySelector('#filename').textContent==='A.md');assert.equal((await snap()).raw,editedA.raw);assert.deepEqual((await snap()).selection,editedA.selection);await action('undo');assert.equal((await snap()).raw,await page.evaluate(()=>window.__docs.a.raw));await action('redo');assert.equal((await snap()).raw,editedA.raw);checks.push('independent A/B unsaved content, selection and full undo/redo preserve raw BOM/mixed EOL bytes');
 await page.getByRole('tab',{name:/B.md/}).click();await page.waitForFunction(()=>document.querySelector('#filename').textContent==='B.md');assert.equal((await snap()).raw,editedB.raw);assert.deepEqual((await snap()).selection,editedB.selection);await action('undo');assert.equal((await snap()).raw,await page.evaluate(()=>window.__docs.b.raw));await action('redo');assert.equal((await snap()).raw,editedB.raw);
 await page.locator('.cm-content').dispatchEvent('compositionstart');await page.getByRole('tab',{name:/A.md/}).click();assert.equal(await page.locator('#filename').textContent(),'B.md');await page.locator('.cm-content').dispatchEvent('compositionend');await page.waitForTimeout(100);checks.push('candidate composition blocks switching without source loss');
 await page.getByRole('button',{name:'关闭 B.md',exact:true}).click();assert.equal((await snap()).raw,editedB.raw);assert.equal(await page.getByRole('tab').count(),2);checks.push('cancel close retains dirty source and both tabs');
 await page.getByRole('tab',{name:/A.md/}).click();await page.waitForFunction(()=>document.querySelector('#filename').textContent==='A.md');await action('save');const save=await page.evaluate(()=>window.__messages.filter(m=>m.command==='save').at(-1));assert.equal(save.tabID,'a');assert.equal(save.raw,editedA.raw);
 await page.getByRole('tab',{name:/B.md/}).click();await page.waitForFunction(()=>document.querySelector('#filename').textContent==='B.md');await page.evaluate(save=>window.mokune.receive({type:'saved',tabID:'a',revision:save.revision,name:'A.md',documentKey:'/demo/A.md'}),save);assert.equal((await snap()).raw,editedB.raw);await page.getByRole('tab',{name:/A.md/}).click();await page.waitForFunction(()=>document.querySelector('#filename').textContent==='A.md');assert.equal((await snap()).raw,editedA.raw);assert.equal(await page.locator('#save-status').textContent(),'已保存');checks.push('delayed save acknowledgement updates only its originating tab');
 await page.evaluate(()=>window.mokune.receive({type:'conflict',tabID:'b'}));assert.equal(await page.locator('#notice').isVisible(),false);await page.getByRole('tab',{name:/B.md/}).click();await page.waitForFunction(()=>document.querySelector('#filename').textContent==='B.md');assert.ok((await page.locator('#save-status').textContent()).includes('外部更改'));assert.equal((await snap()).raw,editedB.raw);checks.push('inactive conflict remains isolated and is shown on activation');
 const dirs=['研发 甲组','研发 乙组'];
 const longName='一份需要在标签中截断的很长很长的中文 Markdown 记录.md';
 const longPaths=dirs.map(dir=>'/文档库/'+dir+'/'+('过长的目录片段/'.repeat(12))+longName);
 await page.evaluate(({longName,longPaths})=>{
  window.__wideItems=Array.from({length:17},(_,i)=>({id:`wide-${i}`,name:`文稿 ${i}.md`,path:`/文档库/文稿 ${i}.md`}));
  window.__wideItems[14]={id:'wide-14',name:longName,path:longPaths[0]};
  window.__wideItems[15]={id:'wide-15',name:longName,path:longPaths[1]};
  window.__closed=[{id:'most-recent',name:'记录.md',path:'/文稿/最新/记录.md'},{id:'older',name:'记录.md',path:'/文稿/更早/记录.md'}];
  window.__wideTabs=active=>window.mokune.receive({type:'tabs',active,items:window.__wideItems,canReopen:true,closed:window.__closed});
  window.__wideTabs('wide-14');
 },{longName,longPaths});
 const activeVisible=()=>page.waitForFunction(()=>{
  const strip=document.querySelector('.document-tab-strip'),row=strip.querySelector('.document-tab.active');
  const frame=strip.getBoundingClientRect(),item=row.getBoundingClientRect();
  return item.left>=frame.left-1&&item.right<=frame.right+1;
 });
 const tooltip=page.getByRole('tooltip');
 for(let n=0;n<2;n++){
  const id='wide-'+(14+n);
  await page.evaluate(id=>window.__wideTabs(id),id);
  await activeVisible();
  await page.locator(`[data-tab="${id}"] .tab-name`).hover();
  await tooltip.waitFor();assert.equal(await tooltip.textContent(),longPaths[n]);
  assert.equal(await page.locator(`[data-tab="${id}"] [role=tab]`).getAttribute('aria-description'),longPaths[n]);
  await page.mouse.move(600,410);await tooltip.waitFor({state:'hidden'});
 }
 checks.push('hover shows each full path for visually identical long tab names');
 await page.setViewportSize({width:480,height:620});await activeVisible();
 await page.evaluate(()=>document.documentElement.style.zoom='1.4');await activeVisible();
 await page.setViewportSize({width:520,height:650});await activeVisible();
 const browse=page.getByRole('button',{name:'最近关闭的标签',exact:true});
 const browseRect=await browse.boundingBox();assert.ok(browseRect.x+browseRect.width<=520);
 await page.evaluate(()=>window.__wideTabs('wide-0'));await activeVisible();
 await page.evaluate(()=>window.__wideTabs('wide-16'));await activeVisible();
 await page.evaluate(()=>document.documentElement.style.zoom='1');await activeVisible();
 checks.push('active tabs stay fully visible across resize, zoom and switches; recent controls remain in view');

 const finder=page.getByRole('combobox',{name:'最近关闭的标签'}),dialog=page.locator('#utility-panel');
 await browse.click();await finder.waitFor();
 assert.equal(await dialog.getAttribute('data-anchored'),'');
 assert.deepEqual(await dialog.getByRole('option').locator('span').allTextContents(),['/文稿/最新/记录.md','/文稿/更早/记录.md']);
 await finder.fill('更早');await dialog.getByRole('option',{name:/更早/}).waitFor();
 await finder.press('Enter');await dialog.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.__messages.findLast(m=>m.command==='reopenClosedTab').id),'older');
 await browse.click();await finder.waitFor();await finder.press('Escape');
 assert.equal(await browse.evaluate(button=>button===document.activeElement),true);
 await page.getByRole('button',{name:'恢复关闭的标签',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.__messages.findLast(m=>m.command==='reopenClosedTab').id),undefined);
 await page.keyboard.press('Meta+Shift+t');
 assert.equal(await page.evaluate(()=>window.__messages.filter(m=>m.command==='reopenClosedTab').length),3);
 checks.push('search and choose an older closure by path, Escape restores the anchor, and direct latest restore remains available');
 await page.evaluate(()=>{window.__wideItems[16].preview=true;window.__wideTabs('wide-16');});
 await activeVisible();
 const previewTab=page.locator('[data-tab="wide-16"]');
 assert.equal(await previewTab.getAttribute('class'),'document-tab active preview');
 await previewTab.click({button:'right'});
 await page.getByRole('menuitem',{name:'保留预览标签',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.__messages.findLast(m=>m.command==='keepPreviewTab').id),'wide-16');
 checks.push('preview tab styling and explicit keep action stay in the existing tab row and menu');

 await page.screenshot({path:'docs/design/renders/multitab-editor.png'});assert.deepEqual(errors,[]);await writeFile('docs/TABS-TEST-RESULTS.json',JSON.stringify({checks,errors},null,2));console.log('Tabs checks: '+checks.length+' passed');
}finally{await browser.close();}
