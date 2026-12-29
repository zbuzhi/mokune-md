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
 const load=raw=>receive({type:'load',raw,name:'分词验收.md',tabID:'words',hasPath:true,replace:true});
 const action=action=>receive({type:'action',action});
 const jump=(line,column=1)=>receive({type:'action',action:'navigateLine',line,column});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const press=key=>page.keyboard.press(key);
 async function ranges(){return (await snap()).selection.ranges.map(r=>[r.anchor,r.head]);}
 const raw='\ufeff今天编辑中文文稿，中文。\r\n中文\n';
 await load(raw);
 for(const sourceMode of [false,true]){
  if((await snap()).sourceMode!==sourceMode)await action('source');
  await jump(1);
  for(const end of [2,4,6,8]){
   await press('Alt+ArrowRight');assert.deepEqual(await ranges(),[[end,end]]);
  }
  await press('Alt+ArrowLeft');assert.deepEqual(await ranges(),[[6,6]]);
  // Keep the original anchor while reversing direction and crossing it.
  for(const [key,end] of [['Left',4],['Left',2],['Right',4],['Right',6],['Right',8]]){
   await press('Alt+Shift+Arrow'+key);assert.deepEqual(await ranges(),[[6,end]]);
  }
  await press('Alt+ArrowLeft');assert.deepEqual(await ranges(),[[6,6]]);
 }
 console.log('1. Live and source word motion; 2. Anchored forward and reversed selections');

 await load('中文  abc_123，👨‍👩‍👧‍👦测试');
 await jump(1,3);
 await press('Alt+ArrowRight');assert.deepEqual(await ranges(),[[11,11]]);
 await press('Alt+ArrowRight');assert.deepEqual(await ranges(),[[12,12]]);
 await press('Alt+Shift+ArrowRight');
 assert.equal((await snap()).text.slice(...(await ranges())[0]),'👨‍👩‍👧‍👦');
 await load('中文 𠀀 e\u0301');
 await jump(1,3);await press('Alt+ArrowRight');assert.deepEqual(await ranges(),[[5,5]]);
 await press('Alt+Shift+ArrowRight');
 assert.equal((await snap()).text.slice(...(await ranges())[0]),' e\u0301');
 console.log('3. Mixed words, punctuation and whitespace; 4. Emoji, supplementary Han and combining marks');

 await load(raw);await jump(1,9);await press('Meta+d');assert.deepEqual(await ranges(),[[6,8]]);
 await jump(2,2);
 await press('Meta+d');assert.deepEqual(await ranges(),[[13,15]]);
 await press('Meta+d');assert.deepEqual(await ranges(),[[4,6],[13,15]]);
 await press('Meta+d');await press('Meta+d');assert.deepEqual(await ranges(),[[4,6],[9,11],[13,15]]);
 await page.keyboard.insertText('汉字');assert.equal((await snap()).raw,raw.replaceAll('中文','汉字'));
 await action('undo');assert.equal((await snap()).raw,raw);
 await action('redo');assert.equal((await snap()).raw,raw.replaceAll('中文','汉字'));
 console.log('5. Select next occurrence with wrap and no duplicates; 6. Multi-selection replacement, BOM, EOL, undo and redo');

 await load(raw);await jump(1,6);await action('reading');
 await press('Meta+d');assert.deepEqual(await ranges(),[[4,6]]);
 await press('Alt+Shift+ArrowRight');assert.deepEqual(await ranges(),[[4,8]]);
 await press('Backspace');assert.equal((await snap()).raw,raw);await action('reading');
 await action('find');
 const search=page.getByRole('textbox',{name:'查找',exact:true});
 await search.fill('中文');await search.focus();
 const beforeFind=await ranges();
 await press('Alt+Shift+ArrowLeft');await press('Meta+d');
 assert.deepEqual(await ranges(),beforeFind);assert.equal((await snap()).raw,raw);
 await page.getByRole('button',{name:'关闭查找',exact:true}).click();
 console.log('7. Read-only selection; 8. Find-field shortcuts stay in the field');

 await load('甲乙\r\n');await jump(1,2);
 const session=await page.context().newCDPSession(page);
 await session.send('Input.imeSetComposition',{text:'ni',selectionStart:2,selectionEnd:2});
 await page.waitForFunction(()=>window.mokune.snapshot().composing);
 const marked=await snap();
 await page.evaluate(()=>{
  const el=document.querySelector('.cm-content');
  for(const init of [{key:'ArrowRight',altKey:true,shiftKey:true},{key:'d',code:'KeyD',metaKey:true}]){
   const event=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,isComposing:true,...init});
   if(!el.dispatchEvent(event))throw Error('Editor consumed candidate key');
  }
 });
 assert.deepEqual((await snap()).selection,marked.selection);
 await session.send('Input.insertText',{text:'你好'});
 await page.waitForFunction(()=>!window.mokune.snapshot().composing);
 assert.equal((await snap()).raw,'甲你好乙\r\n');assert.deepEqual(await ranges(),[[3,3]]);
 await page.waitForTimeout(120);
 await press('Alt+Shift+ArrowLeft');assert.deepEqual(await ranges(),[[3,1]]);
 console.log('9. IME preedit preserves candidate keys; 10. Chinese commit stays at the caret and word motion resumes');
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
