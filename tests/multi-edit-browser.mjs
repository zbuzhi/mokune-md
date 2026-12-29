import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createTestPage} from './browser-page.mjs';

const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await createTestPage(browser);
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));
  window.webkit={messageHandlers:{mokune:{postMessage(){}}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=message=>page.evaluate(message=>window.mokune.receive(message),message);
 const load=raw=>receive({type:'load',raw,name:'批量编辑.md',tabID:'multi',hasPath:true,replace:true});
 const action=action=>receive({type:'action',action});
 const jump=(line,column=1)=>receive({type:'action',action:'navigateLine',line,column});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const press=key=>page.keyboard.press(key);
 const next=()=>press('Meta+d'),all=()=>press('Meta+Shift+l');
 const ranges=async()=> (await snap()).selection.ranges.map(({anchor,head})=>[anchor,head]);
 const raw='\ufeff中文中文\r\n中文。\n前中文后';
 for(const source of [false,true]){
  await load(raw);if((await snap()).sourceMode!==source)await action('source');
  await jump(2,2);await all();
  assert.deepEqual(await ranges(),[[0,2],[2,4],[5,7],[10,12]]);
  assert.equal((await snap()).selection.main,2);
  await page.waitForFunction(()=>document.querySelector('#word-count').textContent.startsWith('4 处 · 选区 8 字'));
  await press('Escape');assert.deepEqual(await ranges(),[[5,7]]);
  await press('Escape');assert.deepEqual(await ranges(),[[7,7]]);
 }
 console.log('1. From a Chinese caret, select all adjacent or embedded occurrences and keep the primary on Escape');

 await load(raw);await jump(2,2);
 await next();await next();const previous=(await snap()).selection;
 await all();const expanded=(await snap()).selection;assert.equal(expanded.ranges.length,4);
 await press('Meta+u');assert.deepEqual((await snap()).selection,previous);
 await press('Meta+Shift+u');assert.deepEqual((await snap()).selection,expanded);
 await page.keyboard.insertText('汉语');assert.equal((await snap()).raw,raw.replaceAll('中文','汉语'));
 await press('Meta+z');assert.equal((await snap()).raw,raw);assert.deepEqual((await snap()).selection,expanded);
 console.log('2. Grow after Command-D, undo and redo the selection, replace and undo with the BOM and each original EOL');

 await load('中文，中文，中文');await jump(1,6);
 await press('Shift+ArrowLeft');await press('Shift+ArrowLeft');await all();
 assert.deepEqual(await ranges(),[[2,0],[5,3],[8,6]]);
 assert.equal((await snap()).selection.main,1);
 await press('Meta+b');assert.equal((await snap()).raw,'**中文**，**中文**，**中文**');
 assert.ok((await ranges()).every(([anchor,head])=>anchor>head));
 await press('Meta+z');assert.deepEqual(await ranges(),[[2,0],[5,3],[8,6]]);
 console.log('3. Reverse multi-selection, bold on every range and exact undo direction');

 await load('code_a code_a code_a Code_a code_abc');await jump(1,9);
 await all();assert.deepEqual(await ranges(),[[0,6],[7,13],[14,20]]);
 await press('ArrowRight');
 await page.waitForFunction(()=>document.querySelector('#word-count').textContent.startsWith('3 个光标 · '));
 await press('Escape');assert.deepEqual(await ranges(),[[13,13]]);
 console.log('4. Case-sensitive identifiers, count of cursors and primary cursor retention');

 await load('aaaa');await jump(1,2);await press('Shift+ArrowRight');await press('Shift+ArrowRight');
 await all();assert.deepEqual(await ranges(),[[1,3]]);
 await load('e e\u0301 e Ｅ ｅ');await jump(1,1);await press('Shift+ArrowRight');await all();
 assert.deepEqual(await ranges(),[[0,1],[5,6]]);
 console.log('5. Overlap, full-width forms and combining characters cannot expand a literal edit');

 await load('甲乙甲乙甲乙');await action('find');
 const field=page.getByRole('textbox',{name:'查找',exact:true});
 await field.fill('乙');await field.press('Meta+Shift+l');
 assert.deepEqual(await ranges(),[[1,2],[3,4],[5,6]]);
 assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('.cm-content')),true);
 await press('Escape');assert.deepEqual(await ranges(),[[1,2],[3,4],[5,6]]);
 console.log('6. Unscoped find selects the actual query and transfers focus back to the editor');

 await load('测试 测试');await jump(1,1);await action('reading');await all();
 assert.equal((await ranges()).length,2);await press('Backspace');await press('Meta+b');
 assert.equal((await snap()).raw,'测试 测试');await action('reading');
 console.log('7. Selection remains available in reading mode without permitting bulk modifications');

 await load('甲乙');await jump(1,2);
 const session=await page.context().newCDPSession(page);
 await session.send('Input.imeSetComposition',{text:'ni hao',selectionStart:6,selectionEnd:6});
 const before=await snap();
 await page.evaluate(()=>{
  for(const [key,code,shiftKey] of [['d','KeyD',false],['l','KeyL',true],['u','KeyU',false]]){
   const event=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,metaKey:true,isComposing:true,key,code,shiftKey});
   if(!document.querySelector('.cm-content').dispatchEvent(event))throw Error('Command consumed while composing');
  }
 });
 assert.deepEqual((await snap()).selection,before.selection);
 assert.equal((await snap()).raw,before.raw);
 await session.send('Input.insertText',{text:'你好'});
 await press('Alt+Shift+ArrowLeft');assert.deepEqual(await ranges(),[[3,1]]);
 console.log('8. Marked text is protected and the first deliberate motion after commit works immediately');

 await load('x '.repeat(1001));await jump(1,1);const old=(await snap()).selection;
 await all();assert.deepEqual((await snap()).selection,old);
 assert.match(await page.locator('#editor-edit-status').textContent(),/1000/);
 console.log('9. Over-limit operations preserve the original selection without partial replacement');
 await load('**中文**\n'.repeat(1000));
 if((await snap()).sourceMode)await action('source');
 await jump(501,4);const start=Date.now();await all();const state=await snap();
 assert.equal(state.selection.ranges.length,1000);assert.equal(state.selection.main,500);
 assert.equal(state.raw,'**中文**\n'.repeat(1000));
 assert.deepEqual(errors,[]);
 console.log('10. 1000 exact live-preview matches, active range preserved in',Date.now()-start,'ms');
 const mark=text=>session.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 const commit=text=>session.send('Input.insertText',{text});
 const settled=()=>page.waitForFunction(()=>!window.mokune.snapshot().composing);
 for(const source of [false,true]){
  for(const [raw,line,column] of [
   ['中文中文中文',1,4],['标题 *标题* 标题',1,6],['\ufeff标题\r\n标题 标题\n标题',2,2]
  ]){
   await load(raw);if((await snap()).sourceMode!==source)await action('source');
   await jump(line,column);await all();const before=await snap();
   const original=raw.includes('标题')?'标题':'中文';
   assert.ok(before.selection.ranges.length>=3);
   await mark('ni');await mark('ni hao');await mark('ni');
   const during=await snap();
   assert.equal(during.raw.split('ni').length,2);
   assert.equal(during.raw.split(original).length,before.selection.ranges.length);
   await commit('你好呀');await settled();const written=await snap();
   assert.equal(written.raw,raw.replaceAll(original,'你好呀'));
   assert.equal(written.selection.main,before.selection.main);
   assert.equal(written.selection.ranges.length,before.selection.ranges.length);
   for(const {anchor,head} of written.selection.ranges){
    assert.equal(head,anchor);assert.equal(written.text.slice(head-3,head),'你好呀');
   }
   await press('Backspace');assert.equal((await snap()).raw,raw.replaceAll(original,'你好'));
   await press('Meta+z');assert.deepEqual((await snap()).selection,written.selection);
   await press('Meta+z');assert.equal((await snap()).raw,raw);assert.deepEqual((await snap()).selection,before.selection);
   await press('Meta+Shift+z');assert.equal((await snap()).raw,written.raw);
   assert.deepEqual((await snap()).selection,written.selection);
  }
 }
 console.log('11. Only the primary range carries preedit. Adjacent, formatted and mixed-EOL occurrences commit together and undo exactly');
 await load('标题 标题 标题');await jump(1,5);await all();await press('ArrowRight');
 const cursors=await snap();await mark('ni hao');await commit('你好');await press('Backspace');
 assert.equal((await snap()).raw,'标题你 标题你 标题你');
 await press('Meta+z');assert.equal((await snap()).raw,'标题你好 标题你好 标题你好');
 await press('Meta+z');assert.deepEqual((await snap()).selection,cursors.selection);
 assert.equal((await snap()).raw,cursors.raw);
 console.log('12. IME insertion at multiple empty cursors followed by immediate backspace');
 for(const raw of ['标题 标题','\ufeff标题\r\n标题\n标题']){
  await load(raw);await jump(1,2);await all();const before=await snap();
  await mark('ni');await mark('');await settled();
  assert.equal((await snap()).raw,raw);assert.deepEqual((await snap()).selection,before.selection);
 }
 console.log('13. Cancelling composition restores the selected words, directions and line endings');
 for(const multi of [false,true]){
  const raw='\ufeff甲\r\n乙\n甲\n乙';
  await load(raw);await jump(1);
  for(let i=0;i<3;i++)await press('Shift+ArrowRight');
  if(multi)await all();
  const before=await snap();
  assert.equal(before.selection.ranges.length,multi?2:1);
  await mark('ni');await mark('');await settled();
  assert.equal((await snap()).raw,raw);assert.deepEqual((await snap()).selection,before.selection);
  await mark('ni');await commit('你');await settled();
  assert.equal((await snap()).raw,multi?'\ufeff你\n你':'\ufeff你\n甲\n乙');
  await press('Meta+z');assert.equal((await snap()).raw,raw);
  assert.deepEqual((await snap()).selection,before.selection);
 }
 console.log('14. Cross-line selections restore their original CRLF on cancellation and undo');
 for(const [key,expected] of [['Space','你  你  你 '],['a','你a 你a 你a'],['ArrowRight','你 你 你']]){
  await load('中文 中文 中文');await jump(1);await all();await mark('ni');await commit('你');
  await press(key);assert.equal((await snap()).raw,expected);
  assert.equal((await ranges()).length,3);
 }
 await load('中文 中文 中文');await jump(1);await all();
 await mark('ni');await commit('你');await mark('hao');await commit('好');await settled();
 assert.equal((await snap()).raw,'你好 你好 你好');
 await press('Meta+z');assert.equal((await snap()).raw,'你 你 你');
 console.log('15. Immediate typing, movement or another commitment cannot leave secondary cursors behind');
 for(const kind of ['caret','selection','multi']){
  const initial='\ufeff中文 中文\r\n中文\n尾';
  await load(initial);await jump(1);
  await page.keyboard.insertText('x');
  if(kind==='selection')await press('Shift+ArrowRight');
  if(kind==='multi')await all();
  const before=await snap();
  for(let attempt=0;attempt<2;attempt++){
   await mark('ni');await mark('');await settled();
   assert.equal((await snap()).raw,before.raw);
   assert.deepEqual((await snap()).selection,before.selection);
  }
  await press('Meta+z');assert.equal((await snap()).raw,initial,kind+' phantom undo');
  const undone=await snap();
  await mark('hao');await mark('');await settled();
  assert.deepEqual((await snap()).selection,undone.selection);
  await press('Meta+Shift+z');assert.equal((await snap()).raw,before.raw,kind+' lost redo');
  await press('Meta+z');assert.equal((await snap()).raw,initial);
 }
 console.log('16. Repeated cancellation leaves undo and redo intact at a caret, selection and multiple ranges');
 await load('标题 标题 标题');await jump(1,5);await all();
 await mark("ni'hao");await commit('你好');await settled();
 const committed=await snap();
 assert.equal(committed.raw,'你好 你好 你好');
 assert.equal(committed.selection.main,1);assert.deepEqual(await ranges(),[[2,2],[5,5],[8,8]]);
 await press('Alt+Backspace');
 const deleted=await snap();
 assert.equal(deleted.raw,'  ');assert.deepEqual(await ranges(),[[0,0],[1,1],[2,2]]);
 await press('Meta+z');assert.deepEqual((await snap()).selection,committed.selection);
 await mark('ni');assert.equal((await snap()).raw,'你好 你好ni 你好');
 await mark('');await settled();
 assert.equal((await snap()).raw,committed.raw);assert.deepEqual((await snap()).selection,committed.selection);
 await press('Meta+Shift+z');
 assert.equal((await snap()).raw,deleted.raw);assert.deepEqual((await snap()).selection,deleted.selection);
 await press('Meta+z');
 assert.equal((await snap()).raw,committed.raw);assert.deepEqual((await snap()).selection,committed.selection);
 console.log('17. Cancelling the next composition after a three-cursor word undo retains the redo and the middle primary');
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
