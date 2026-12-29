import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createTestPage} from './browser-page.mjs';

const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await createTestPage(browser);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));
  window.webkit={messageHandlers:{mokune:{postMessage(){}}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=m=>page.evaluate(m=>window.mokune.receive(m),m);
 const load=raw=>receive({type:'load',tabID:'delete',raw,hasPath:true,name:'按词删除.md',replace:true});
 const action=action=>receive({type:'action',action});
 const jump=(line,column)=>receive({type:'action',action:'navigateLine',line,column});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const press=key=>page.keyboard.press(key);
 async function expect(raw,anchor,head=anchor){
  const state=await snap();
  assert.equal(state.raw,raw);
  assert.deepEqual(state.selection.ranges,[{anchor,head}]);
 }
 const raw='\ufeff今天编辑中文文稿。\r\n末行\n';
 for(const source of [false,true]){
  await load(raw);
  if((await snap()).sourceMode!==source)await action('source');
  await jump(1,7);await press('Alt+Backspace');await expect(raw.replace('中文',''),4);
  await press('Alt+Backspace');await expect(raw.replace('编辑中文',''),2);
  await press('Meta+z');await expect(raw.replace('中文',''),4);
  await press('Meta+z');await expect(raw,6);
  await press('Meta+Shift+z');await expect(raw.replace('中文',''),4);
 }
 console.log('1. Backward word deletion, key repeat, per-step undo and redo in both modes');
 await load(raw);await jump(1,4);
 await press('Alt+Delete');await expect(raw.replace('编辑','编'),3);
 await press('Meta+z');await expect(raw,3);
 await press('Alt+Backspace');await expect(raw.replace('编辑','辑'),2);
 await press('Meta+z');await expect(raw,3);
 console.log('2. Forward and backward deletion inside a Chinese word restore the exact caret');

 await jump(1,9);await press('Alt+Shift+ArrowLeft');await press('Alt+Shift+ArrowLeft');
 await expect(raw,8,4);
 await press('Alt+Delete');await expect(raw.replace('中文文稿',''),4);
 await press('Meta+z');await expect(raw,8,4);
 console.log('3. Reversed selection deletes just the selection and undo restores its direction');

 const multi='\ufeff今天中文\r\n中文\n中文';
 await load(multi);await jump(1,4);
 for(let i=0;i<3;i++)await press('Meta+d');
 await press('ArrowRight');
 const before=await snap();assert.equal(before.selection.ranges.length,3);
 await press('Alt+Backspace');const deleted=await snap();
 assert.equal(deleted.raw,'\ufeff今天\r\n\n');
 assert.deepEqual(deleted.selection.ranges.map(r=>r.head),[2,3,4]);
 await press('Meta+z');assert.deepEqual((await snap()).selection,before.selection);assert.equal((await snap()).raw,multi);
 console.log('4. All cursors and the main range survive multi-cursor undo');

 await load('前\r\n\r\n后\r末');await jump(2,1);
 await press('Alt+Backspace');await expect('前\r\n后\r末',1);
 await press('Meta+z');await expect('前\r\n\r\n后\r末',2);
 await press('Alt+Delete');await expect('前\r\n后\r末',2);
 await press('Meta+z');await expect('前\r\n\r\n后\r末',2);
 await jump(1,1);await press('Alt+Backspace');await expect('前\r\n\r\n后\r末',0);
 await jump(4,2);await press('Alt+Delete');await expect('前\r\n\r\n后\r末',6);
 console.log('5. Line joins, empty lines, document edges and mixed line endings');

 const mixed='中文  foo_bar，👩🏽‍💻e\u0301';
 await load(mixed);await jump(1,mixed.length+1);
 for(const token of ['e\u0301','👩🏽‍💻','，','foo_bar']){
  const previous=await snap(),expected=previous.text.slice(0,-token.length);
  await press('Alt+Backspace');await expect(expected,expected.length);
 }
 await load('甲👩🏽‍💻乙');await jump(1,3);
 await press('Alt+Backspace');await expect('甲乙',1);
 await press('Meta+z');await expect('甲👩🏽‍💻乙',2);
 await load('one  two');await jump(1,6);await press('Alt+Backspace');await expect('onetwo',3);
 console.log('6. Combining accents, emoji, punctuation, identifiers and English spacing');

 await load('甲中文乙');await jump(1,4);
 await press('Backspace');await expect('甲中乙',2);
 await press('Alt+Backspace');await expect('甲乙',1);
 await press('Meta+z');await expect('甲中乙',2);
 await press('Meta+z');await expect('甲中文乙',3);
 console.log('7. Ordinary backspace and word deletion keep distinct undo steps');

 await action('reading');
 await press('Alt+Delete');await press('Alt+Backspace');await expect('甲中文乙',3);
 await action('reading');await action('find');
 const search=page.getByRole('textbox',{name:'查找',exact:true});
 await search.fill('待删 abc');await search.press('End');await search.press('Alt+Backspace');
 assert.equal(await search.inputValue(),'待删 ');assert.equal((await snap()).raw,'甲中文乙');
 await page.getByRole('button',{name:'关闭查找',exact:true}).click();
 console.log('8. Read-only document and find-field focus protect the underlying text');

 const session=await page.context().newCDPSession(page);
 const preedit=text=>session.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 await load('甲乙\r\n');await jump(1,2);
 await preedit('nih');await page.waitForFunction(()=>window.mokune.snapshot().composing);
 const marked=await snap();
 await page.evaluate(()=>{
  for(const init of [{key:'Backspace'},{key:'Backspace',altKey:true},{key:'Delete',altKey:true}]){
   const event=new KeyboardEvent('keydown',{...init,bubbles:true,cancelable:true,isComposing:true});
   if(!document.querySelector('.cm-content').dispatchEvent(event))throw Error('Editor consumed candidate deletion');
  }
 });
 assert.equal((await snap()).raw,marked.raw);assert.deepEqual((await snap()).selection,marked.selection);
 await preedit('ni');await expect('甲ni乙\r\n',3);
 await preedit('妮');await expect('甲妮乙\r\n',2);
 await session.send('Input.insertText',{text:'你'});
 await page.waitForFunction(()=>!window.mokune.snapshot().composing);await expect('甲你乙\r\n',2);
 console.log('9. Preedit shortening, candidate replacement and commit preserve both surrounding characters');
 await page.waitForTimeout(120);
 await press('Alt+Backspace');await expect('甲乙\r\n',1);
 await press('Meta+z');await expect('甲你乙\r\n',2);
 await press('Backspace');await expect('甲乙\r\n',1);
 await press('Meta+z');await expect('甲你乙\r\n',2);
 assert.deepEqual(errors,[]);
 console.log('10. After committing a candidate, both kinds of deletion undo to the original caret');

 // Send the key right after compositionend, before the 40ms idle release.
 // A delete and the preceding committed word must remain separate edits.
 for(const source of [false,true]){
  for(const key of ['Backspace','Alt+Backspace']){
   await load('\ufeff甲乙\r\n');
   if((await snap()).sourceMode!==source)await action('source');
   await jump(1,2);
   await preedit('ni hao');
   await session.send('Input.insertText',{text:'你好'});
   await press(key);
   const single=key==='Backspace',deleted=single?'\ufeff甲你乙\r\n':'\ufeff甲乙\r\n';
   await expect(deleted,single?2:1);
   await press('Meta+z');await expect('\ufeff甲你好乙\r\n',3);
   await press('Meta+z');await expect('\ufeff甲乙\r\n',1);
   await press('Meta+Shift+z');await expect('\ufeff甲你好乙\r\n',3);
   await press('Meta+Shift+z');await expect(deleted,single?2:1);
  }
 }
 console.log('11. Immediate deletion after commit, two-step undo and redo in both modes');
 await load('前后');await jump(1,2);
 await page.keyboard.insertText('A');
 for(const [letters,word] of [['ni','你'],['hao','好']]){
  await preedit(letters);await session.send('Input.insertText',{text:word});
 }
 await press('Backspace');await expect('前A你后',3);
 for(const [text,caret] of [['前A你好后',4],['前A你后',3],['前A后',2],['前后',1]]){
  await press('Meta+z');await expect(text,caret);
 }
 console.log('12. Rapid successive commits neither merge with previous typing nor cancel each other');
 await load('甲👩🏽‍💻乙\r\n');await jump(1,3);
 await press('Delete');await expect('甲乙\r\n',1);
 await press('Meta+z');await expect('甲👩🏽‍💻乙\r\n',2);
 await jump(1,9);await press('Backspace');await expect('甲乙\r\n',1);
 await press('Meta+z');await expect('甲👩🏽‍💻乙\r\n',8);
 await load('甲e\u0301乙');await jump(1,4);
 await press('Backspace');await expect('甲乙',1);
 await press('Meta+z');await expect('甲e\u0301乙',3);
 assert.deepEqual(errors,[]);
 console.log('13. Ordinary delete handles whole graphemes without changing undo positions');
}finally{await browser.close();}
