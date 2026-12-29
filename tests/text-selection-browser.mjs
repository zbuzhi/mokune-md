import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createTestPage} from './browser-page.mjs';

const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
try{
 const page=await createTestPage(browser,{viewport:{width:1100,height:850}});
 await page.addInitScript(()=>{window.webkit={messageHandlers:{mokune:{postMessage(){}}}};localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));});
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const raw='\ufeff# Selection\r\n\r\nBefore **wording** after\r\n\n我在北京大学读书。\r\n\r\n'+('Soft wrapped text remains inside its actual bounds. '.repeat(7))+'\r\n\r\n```js\r\nconst token = 42;\r\n  const value = token;\r\n```\r\n';
 await page.evaluate(raw=>window.mokune.receive({type:'load',raw,name:'selection.md',hasPath:true}),raw);
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const action=action=>page.evaluate(action=>window.mokune.receive({type:'action',action}),action);
 const selected=async()=>{const {text,selection}=await snap(),{anchor,head}=selection.ranges[selection.main];return text.slice(Math.min(anchor,head),Math.max(anchor,head));};
 async function point(word,offset=1){
  return page.locator('.cm-content').evaluate((content,{word,offset})=>{
   const walker=document.createTreeWalker(content,NodeFilter.SHOW_TEXT);
   for(let node=walker.nextNode();node;node=walker.nextNode()){
    const index=node.data.indexOf(word);
    if(index<0)continue;
    const range=document.createRange();range.setStart(node,index+offset);range.setEnd(node,index+offset+1);
    const box=range.getBoundingClientRect();return {x:box.left+box.width*.3,y:box.top+box.height/2};
   }
   throw new Error('Missing visible text: '+word);
  },{word,offset});
 }
 async function double(word,offset){const {x,y}=await point(word,offset);await page.mouse.dblclick(x,y);}
 const copyText=()=>page.locator('.cm-content').evaluate(content=>{
  const data=new DataTransfer();
  content.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
  return data.getData('text/plain');
 });
 for(const reading of [false,true]){
  if(reading)await action('reading');
  const start=await point('token',0),end=await point('value',4);
  await page.mouse.move(start.x,start.y);await page.mouse.down();
  await page.mouse.move(end.x,end.y,{steps:10});
  const expected='token = 42;\n  const valu';
  assert.equal(await selected(),expected);
  const paint=await page.locator('.md-code').evaluateAll(lines=>lines.map(line=>
   [...line.querySelectorAll('.md-code-selection')].map(span=>{
    const box=span.getBoundingClientRect();
    if(!box.width||!box.height||getComputedStyle(span).backgroundColor==='rgba(0, 0, 0, 0)')throw Error('Missing visible code selection');
    return span.textContent;
   }).join('')
  ).filter(Boolean));
  assert.deepEqual(paint,['token = 42;','  const valu']);
  await page.mouse.up();
  assert.equal(await copyText(),expected);
  assert.equal((await snap()).raw,raw);
  await page.mouse.click(start.x,start.y);
  assert.equal(await page.locator('.md-code-selection').count(),0);
 }
 await action('reading');
 for(const source of [false,true]){
  if(source)await action('source');
  await double('wording');assert.equal(await selected(),'wording');
  await double('北京');assert.equal(await selected(),'北京');
  await page.keyboard.press('ArrowRight');assert.equal(await selected(),'');
  await page.keyboard.press('Shift+ArrowRight');assert.equal((await selected()).length,1);
  const a=await point('Before',1),b=await point('after',3);
  await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:8});await page.mouse.up();
  assert.match(await selected(),/^efore .*wording.* aft$/);
  await double('token');assert.equal(await selected(),'token');
  await page.waitForFunction(()=>document.querySelector('.md-code-selection, .mokune-selection-layer .cm-selectionBackground')?.getBoundingClientRect().width>0);
  const overlay=await page.locator('.mokune-selection-layer').evaluate(layer=>({z:Number(getComputedStyle(layer).zIndex),pointer:getComputedStyle(layer).pointerEvents}));
  assert.ok(overlay.z>0,'selection must appear over opaque code and active-line backgrounds');
  assert.equal(overlay.pointer,'none');
  await page.keyboard.press('Meta+a');
  await page.waitForFunction(() => document.querySelectorAll('.md-code-selection, .mokune-selection-layer .cm-selectionBackground').length > 8);
  const geometry = await page.locator('.cm-content').evaluate(content => {
   const editor = content.closest('.cm-editor');
   const boxes = [...editor.querySelectorAll('.mokune-selection-layer .cm-selectionBackground')].map(node => node.getBoundingClientRect());
   const textBoxes = [];
   const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
   const range = document.createRange();
   for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest('[contenteditable="false"],.md-marker')) continue;
    range.selectNodeContents(node);
    textBoxes.push(...range.getClientRects());
   }
   const fitsText = boxes.every(box => {
    const sameRow = textBoxes.filter(text =>
     Math.abs(box.top - text.top) <= 1 && Math.abs(box.bottom - text.bottom) <= 1)
     .sort((a, b) => a.left - b.left);
    let covered = box.left;
    for (const text of sameRow) {
     if (text.left > covered + 1) break;
     covered = Math.max(covered, text.right);
    }
    return covered >= box.right - 1;
   });
   const blankRows = [...content.querySelectorAll('.cm-line')].filter(line => !line.textContent).map(line => line.getBoundingClientRect());
   const blankPaint = blankRows.some(row => boxes.some(box => box.top < row.bottom - 1 && box.bottom > row.top + 1));
   return {fitsText, blankPaint};
  });
  assert.deepEqual(geometry, {fitsText:true, blankPaint:false}, 'multiline selection hugs text, excluding blank rows and padding');
  const selectionPaint = await page.locator('.mokune-selection-layer .cm-selectionBackground').first().evaluate(node => ({
   radius: getComputedStyle(node).borderRadius,
   color: getComputedStyle(node).backgroundColor
  }));
  assert.equal(selectionPaint.radius, '3px');
  assert.match(selectionPaint.color, source ? /0\.34/ : /0\.27/);
  await mkdir('output',{recursive:true});
  await page.screenshot({path:source?'output/selection-polish-dark.png':'output/selection-polish-light.png'});
  await double('token');
  assert.equal(await copyText(),'token');
  assert.equal((await snap()).raw,raw);
  await page.keyboard.insertText('renamed');
  assert.equal((await snap()).raw,raw.replace('token','renamed'));
  await action('undo');
  assert.equal((await snap()).raw,raw);
  if(!source){
   await action('appearance');
   await page.locator('[data-theme=graphite]').click();
   await page.locator('#appearance-close').click();
  }
 }
 console.log('Text selection passed in live preview and source mode');
}finally{await browser.close();}
