import {createTestPage} from './browser-page.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
const raw='\ufeff# 区域编辑\r\n\r\n| A | B | C |\r\n| :--- | ---: | :---: |\n| **甲** | x\\|y | 保留一 |\r\n| 第二行 | `code` | 保留二 |\n| 第三行 | 末尾 | 保留三 |\r\n\r\n正文  \r';
const checks=[],errors=[];
try{
 const page=await createTestPage(browser,{viewport:{width:1300,height:950}});page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.__messages=[];window.webkit={messageHandlers:{mokune:{postMessage:m=>{window.__messages.push(m);if(m.command==='copyTableText')setTimeout(()=>window.mokune.receive({type:'clipboardResult',id:m.id}),0);}}}};localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));});
 await page.goto('http://127.0.0.1:4173/dist/web/');await page.waitForFunction(()=>window.mokune);
 const load=async(source=raw)=>{await page.evaluate(raw=>window.mokune.receive({type:'load',raw,name:'区域.md',hasPath:true}),source);await page.waitForTimeout(90);},snap=()=>page.evaluate(()=>window.mokune.snapshot()),action=action=>page.evaluate(action=>window.mokune.receive({type:'action',action}),action);
 const cell=(r,c)=>page.locator(`.md-table-preview [data-row="${r}"][data-column="${c}"]`),selected=()=>page.locator('.table-range-selected').count();
 const center=async(r,c)=>{const b=await cell(r,c).boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};};
 const drag=async(r,c,r2,c2)=>{const a=await center(r,c),b=await center(r2,c2);await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:15});await page.mouse.up();};
 await load();const before=await cell(1,0).boundingBox();await drag(1,0,2,1);assert.equal(await selected(),4);assert.equal((await snap()).raw,raw);assert.deepEqual(await cell(1,0).boundingBox(),before);await page.screenshot({path:'output/table-range-selection.png'});checks.push('plain drag selects a rectangle without layout movement or source mutation');
 await page.keyboard.press('Meta+c');await page.waitForFunction(()=>window.__messages.some(m=>m.command==='copyTableText'));assert.equal(await page.evaluate(()=>window.__messages.find(m=>m.command==='copyTableText').text),'甲\tx|y\r\n第二行\tcode');checks.push('Cmd+C copies only the rectangle as spreadsheet TSV');
 await cell(2,1).click({button:'right'});
 assert.equal(await page.locator('.table-menu-target').textContent(),'第 2 列 · B · 选区 2 行 × 2 列');
 await page.getByRole('menuitem',{name:'当前列居中',exact:true}).click();
 assert.match((await snap()).raw,/\| :--- \| :---: \| :---: \|/);
 await action('undo');assert.equal((await snap()).raw,raw);
 checks.push('column alignment targets the stated column even inside a selection and restores exact Markdown on undo');
 await drag(1,0,2,1);
 await page.keyboard.press('Backspace');let changed=(await snap()).raw;assert.ok(changed.includes('|  |  | 保留一 |'));assert.ok(changed.includes('|  |  | 保留二 |'));assert.ok(changed.includes('| 第三行 | 末尾 | 保留三 |'));await action('undo');assert.equal((await snap()).raw,raw);await action('redo');assert.equal((await snap()).raw,changed);await action('undo');checks.push('Delete clears contents only; one undo/redo restores exact BOM/mixed EOL');
 await load();await cell(1,0).click();assert.equal(await page.locator('.table-cell-input').count(),1);await page.keyboard.press('Escape');await cell(2,1).click({modifiers:['Shift']});assert.equal(await selected(),4);await page.keyboard.press('Shift+ArrowDown');assert.equal(await selected(),6);await page.keyboard.press('Shift+ArrowRight');assert.equal(await selected(),9);await page.keyboard.press('Escape');assert.equal(await selected(),0);assert.equal((await snap()).raw,raw);checks.push('single click edits; Shift-click/arrows extend; Escape cancels without edits');
 await load();await drag(2,1,1,0);assert.equal(await selected(),4);await cell(1,0).click({button:'right'});await page.getByRole('menuitem',{name:'删除选区所在 2 行',exact:true}).click();assert.equal(await page.locator('.md-table-preview tbody tr').count(),1);assert.ok((await snap()).raw.includes('第三行'));await action('undo');assert.equal((await snap()).raw,raw);checks.push('reverse drag and explicit selected-row deletion retain header, other rows and undo');
 await load();await drag(1,0,2,1);await cell(1,0).click({button:'right'});await page.getByRole('menuitem',{name:'删除选区所在 2 列',exact:true}).click();assert.equal(await page.locator('.md-table-preview th').count(),1);assert.equal(await page.locator('.md-table-preview tbody td').count(),3);assert.ok((await snap()).raw.includes('保留二'));await action('undo');assert.equal((await snap()).raw,raw);checks.push('selected-column deletion retains other columns and exact undo');
 await load();await drag(0,0,1,2);await cell(0,0).click({button:'right'});assert.equal(await page.getByRole('menuitem',{name:'删除选区所在 2 行',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('menuitem',{name:'删除选区所在 3 列',exact:true}).isDisabled(),true);await page.keyboard.press('Escape');await action('reading');await drag(1,0,2,1);await page.keyboard.press('Backspace');assert.equal((await snap()).raw,raw);await cell(1,0).click({button:'right'});assert.equal(await page.getByRole('menuitem',{name:'清空选区内容',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('menuitem',{name:/复制选区/}).isEnabled(),true);await page.keyboard.press('Escape');await action('reading');checks.push('header, last column and read-only source protected; read-only region copy available');
 await load();await cell(1,0).click();const field=page.locator('.table-cell-input');await field.fill('草稿中文');await field.dispatchEvent('compositionstart');await cell(2,1).click({modifiers:['Shift']});assert.equal((await snap()).raw,raw);assert.equal(await selected(),0);assert.equal(await field.inputValue(),'草稿中文');await field.dispatchEvent('compositionend');await page.waitForTimeout(90);await page.keyboard.press('Enter');assert.ok((await snap()).raw.includes('草稿中文'));await action('undo');assert.equal((await snap()).raw,raw);checks.push('active Chinese field composition refuses selection/clearing and keeps pending draft');
 await load();await drag(1,0,2,1);const old=await page.locator('.md-table-preview').evaluateHandle(n=>n.__tableSelection);await load('# 另一份文稿\n\n保留内容');await old.evaluate(c=>c.run('clear'));assert.equal((await snap()).raw,'# 另一份文稿\n\n保留内容');checks.push('destroyed widget selection cannot modify another document');
 await load();await cell(1,0).click();await page.locator('.table-cell-input').fill('先提交');await cell(2,1).click({modifiers:['Shift']});assert.equal(await selected(),4);assert.ok((await snap()).raw.includes('先提交'));await page.keyboard.press('Meta+z');assert.equal((await snap()).raw,raw);checks.push('selection after edited cell reacquires rebuilt widget; Cmd+Z from grid preserves history');
 await load();await page.locator('.cm-line').filter({hasText:'正文'}).click();await page.keyboard.press('End');await page.keyboard.insertText('外部段落编辑');const outsideEdit=(await snap()).raw;await drag(1,0,2,1);assert.equal(await selected(),4);await page.keyboard.press('Backspace');assert.ok((await snap()).raw.includes('外部段落编辑'));await action('undo');assert.equal((await snap()).raw,outsideEdit);checks.push('table DOM reused after outside edits reacquires fresh source and preserves prior edit');
 await page.setViewportSize({width:1100,height:450});await load();await drag(1,0,2,1);await cell(1,0).click({button:'right'});const menu=page.getByRole('menu',{name:'表格行列操作'}),menuBox=await menu.boundingBox();assert.ok(menuBox.y>=7&&menuBox.y+menuBox.height<=443);await menu.locator('button').last().scrollIntoViewIfNeeded();assert.ok(await menu.locator('button').last().isVisible());await page.keyboard.press('Escape');checks.push('small window context menu stays within viewport and all region actions remain reachable');
 await load();
 const press=key=>page.keyboard.press(key);
 const focused=(r,c)=>cell(r,c).evaluate(element=>document.activeElement===element);
 await cell(1,0).focus();
 await press('ArrowRight');assert.ok(await focused(1,1));assert.equal(await selected(),1);
 await press('Shift+ArrowDown');await press('Shift+Home');
 assert.ok(await focused(2,0));assert.equal(await selected(),4);
 await press('Shift+F10');
 assert.equal(await page.locator('.table-menu-target').textContent(),'第 1 列 · A · 选区 2 行 × 2 列');
 const popup=await menu.boundingBox(),origin=await cell(2,0).boundingBox();
 assert.ok(Math.abs(popup.x-origin.x)<=10&&popup.y>=8&&popup.y+popup.height<=443);
 await press('End');assert.ok(await page.locator('.table-context-menu button:last-of-type').evaluate(n=>document.activeElement===n));
 await press('Home');await press('ArrowUp');await press('Escape');
 assert.equal(await menu.count(),0);assert.ok(await focused(2,0));assert.equal(await selected(),4);
 await press('End');await press('ArrowRight');assert.ok(await focused(2,2));assert.equal(await selected(),1);
 await press('ArrowDown');await press('ArrowDown');assert.ok(await focused(3,2));
 await press('Enter');assert.equal(await page.locator('.table-cell-input').count(),1);
 await press('Escape');assert.equal((await snap()).raw,raw);
 checks.push('keyboard cell movement, edge clamping, Shift selection, menu placement and focus return');
 await cell(1,0).focus();await press('ContextMenu');await menu.waitFor();
 await load('# 下一篇\n\n正文');assert.equal(await menu.count(),0);
 assert.equal((await snap()).raw,'# 下一篇\n\n正文');
 checks.push('changing documents dismisses the old table menu');
 const rowCount=126;
 const longCode='MATERIAL_CLASSIFICATION_IDENTIFIER_'.repeat(8);
 const longURL='https://example.com/'+('material'.repeat(28));
 const dataRows=Array.from({length:rowCount},(_,i)=>`| ${i+1} | String | ${i===0?'\`'+longCode+'\`':i===1?longURL:'物料 '+(i+1)} |`);
 const longTable='\ufeff'+['# 物料元素字段','','| 参数名 | 类型 | 说明 |','| --- | :---: | ---: |',...dataRows,'','## 成功响应示例',''].join('\r\n');
 const preview=page.locator('.md-table-preview'),scroller=page.locator('.cm-scroller');
 await page.setViewportSize({width:640,height:450});
 await load(longTable);
 await cell(1,2).waitFor();
 assert.equal(await preview.locator('tbody tr').count(),rowCount);
 assert.equal(await cell(rowCount,2).textContent(),'物料 126');
 const layout=await preview.evaluate(section=>{
  const table=section.querySelector('table'),editor=section.closest('.cm-scroller');
  const bounds=section.getBoundingClientRect(),tableBounds=table.getBoundingClientRect();
  const code=table.tBodies[0].rows[0].cells[2].querySelector('code');
  const link=table.tBodies[0].rows[1].cells[2].querySelector('a');
  return {
   overflow:getComputedStyle(section).overflow,
   containsTable:tableBounds.right<=bounds.right&&tableBounds.bottom<=bounds.bottom,
   tableTallerThanViewport:tableBounds.height>editor.clientHeight,
   codeWraps:code.getClientRects().length>1,
   linkWraps:link.getClientRects().length>1,
   fitsEditor:editor.scrollWidth<=editor.clientWidth
  };
 });
 assert.deepEqual(layout,{overflow:'visible',containsTable:true,tableTallerThanViewport:true,codeWraps:true,linkWraps:true,fitsEditor:true});
 await cell(rowCount-1,2).evaluate(el=>{
  const editor=el.closest('.cm-scroller');
  el.focus({preventScroll:true});
  editor.scrollTop+=el.getBoundingClientRect().bottom-editor.getBoundingClientRect().bottom+3;
 });
 const scrollBefore=await scroller.evaluate(el=>el.scrollTop);
 const observer=await preview.evaluateHandle(el=>{
  // Collect writes across keyboard events until the assertions read them.
  const writes=[];
  const recorder=new MutationObserver(records=>writes.push(...records.map(r=>r.target.dataset.row)));
  recorder.observe(el,{subtree:true,attributes:true,attributeFilter:['aria-selected']});
  return {writes,recorder};
 });
 await page.keyboard.press('Shift+ArrowDown');
 assert.equal(await selected(),2);
 assert.equal(await cell(rowCount,2).evaluate(el=>el===document.activeElement),true);
 assert.ok(await scroller.evaluate(el=>el.scrollTop)>scrollBefore);
 assert.equal(await preview.evaluate(el=>el.scrollTop),0);
 assert.deepEqual(await observer.evaluate(o=>o.writes.splice(0)),[String(rowCount-1),String(rowCount)]);
 await page.keyboard.press('Shift+ArrowDown');
 assert.deepEqual(await observer.evaluate(o=>o.writes.splice(0)),[]);
 await page.keyboard.press('Shift+ArrowUp');
 assert.equal(await selected(),1);
 assert.deepEqual(await observer.evaluate(o=>o.writes.splice(0)),[String(rowCount)]);
 await page.keyboard.press('Shift+ArrowDown');
 await observer.evaluate(o=>o.recorder.disconnect());
 await observer.dispose();
 await page.keyboard.press('Escape');
 await cell(2,0).focus();
 await page.keyboard.press('Shift+ArrowDown');
 assert.equal(await selected(),2);
 assert.equal(await cell(3,0).getAttribute('aria-selected'),'true');
 await page.keyboard.press('Escape');
 await cell(2,1).focus();
 for(const [key,endRow,endColumn] of [
  ['ArrowUp',1,1],['ArrowLeft',1,0],['ArrowRight',1,1],['ArrowRight',1,2],
  ['ArrowDown',2,2],['ArrowDown',3,2],['ArrowLeft',3,1],['ArrowLeft',3,0]
 ]){
  await page.keyboard.press('Shift+'+key);
  const expected=[];
  for(let row=Math.min(2,endRow);row<=Math.max(2,endRow);row++){
   for(let col=Math.min(1,endColumn);col<=Math.max(1,endColumn);col++)expected.push([row,col]);
  }
  const actual=await preview.locator('.table-range-selected[aria-selected=true]').evaluateAll(cells=>cells.map(td=>[Number(td.dataset.row),Number(td.dataset.column)]));
  assert.deepEqual(actual,expected);
  assert.equal(await preview.locator('.table-range-anchor').count(),1);
  assert.equal(await cell(endRow,endColumn).evaluate(el=>el===document.activeElement),true);
 }
 await page.keyboard.press('Escape');
 checks.push('long table updates only changed cells and keyboard selection starts at the newly focused cell after Escape');
 await cell(rowCount,2).click({button:'right'});
 await page.getByRole('menuitem',{name:'复制整行',exact:true}).click();
 await page.waitForFunction(()=>window.__messages.some(m=>m.command==='copyTableText'&&m.text==='126\tString\t物料 126'));
 await cell(rowCount,2).click();
 await page.locator('.table-cell-input').fill('末行已编辑');
 await page.keyboard.press('Enter');
 assert.ok((await snap()).raw.includes('| 126 | String | 末行已编辑 |'));
 // History should not scroll the editor to the old text caret above a long
 // table, even if a frame is allowed for CodeMirror's deferred measurement.
 const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await settle();
 for(const operation of ['undo','redo','undo']){
  await action(operation);await settle();
  assert.equal((await snap()).raw,operation==='redo'?longTable.replace('物料 126','末行已编辑'):longTable);
  assert.ok(await cell(rowCount,2).evaluate(el=>{
   const r=el.getBoundingClientRect(),viewport=el.closest('.cm-scroller').getBoundingClientRect();
   return r.top<viewport.bottom&&r.bottom>viewport.top;
  }),operation+' kept the last row on screen');
 }
 checks.push('undo and redo leave the edited row on screen without following an unrelated text caret');
 await scroller.evaluate(el=>{el.scrollTop=el.scrollHeight;});
 const followingLine=page.locator('.cm-line').filter({hasText:'成功响应示例'});
 await followingLine.waitFor();
 assert.ok(await followingLine.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest('.cm-scroller').getBoundingClientRect().bottom));
 checks.push('long table renders every row, wraps inline code and links, scrolls with the document, and supports selecting, copying, editing and undoing the last row');
 assert.deepEqual(errors,[]);await writeFile('output/table-range-browser.json',JSON.stringify({checks,errors},null,2));console.log('Table range browser checks passed: '+checks.length);
}finally{await browser.close();}
