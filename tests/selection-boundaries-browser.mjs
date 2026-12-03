import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await browser.newPage({viewport:{width:950,height:850}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false,softWrap:true}));
  window.webkit={messageHandlers:{mokune:{postMessage(){}}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=payload=>page.evaluate(payload=>window.mokune.receive(payload),payload);
 const action=action=>receive({type:'action',action});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const load=raw=>receive({type:'load',tabID:'a',raw,name:'选区.md',hasPath:true,imageBase:'/tests/fixtures/',replace:true});
 const jump=(line,column=1)=>receive({type:'action',action:'navigateLine',line,column});
 const status=page.locator('#word-count');
 async function pointed(text,offset){
  return page.locator('.cm-content').evaluate((content,{text,offset})=>{
   const walker=document.createTreeWalker(content,NodeFilter.SHOW_TEXT);
   for(let node=walker.nextNode();node;node=walker.nextNode()){
    const index=node.data.indexOf(text);
    if(index<0)continue;
    const range=document.createRange();
    range.setStart(node,index+offset);
    range.setEnd(node,index+offset+1);
    const rect=range.getBoundingClientRect();
    return {x:rect.left+rect.width*.22,y:rect.top+rect.height/2};
   }
   throw new Error('Missing visible text: '+text);
  },{text,offset});
 }
 async function double(text,offset){
  const point=await pointed(text,offset);
  await page.mouse.dblclick(point.x,point.y);
 }
 async function selected(){
  const {text,selection}=await snap(),{anchor,head}=selection.ranges[selection.main];
  return text.slice(Math.min(anchor,head),Math.max(anchor,head));
 }
 async function copy(){
  return page.locator('.cm-content').evaluate(content=>{
   const clipboard=new DataTransfer();
   content.dispatchEvent(new ClipboardEvent('copy',{clipboardData:clipboard,bubbles:true,cancelable:true}));
   return clipboard.getData('text/plain');
  });
 }
 async function mode(source){if((await snap()).sourceMode!==source)await action('source');}

 const mixed='\ufeff我在北京大学读书，api-key_name。\r\n并排 **bolded**`inline_part`[link-word](https://example.com) 终点 After。\n';
 for(const source of [false,true]){
  await load(mixed);
  await mode(source);
  for(const [text,offset,expected] of [['北京',1,'北京'],['api-key_name',4,'api-key_name'],
    ['inline_part',7,'inline_part'],['link-word',4,'link-word']]){
   await double(text,offset);
   assert.equal(await selected(),expected);
   assert.equal(await copy(),expected);
  }
  for(const direction of [1,-1]){
   await load(mixed);
   const left=await pointed('bolded',1),right=await pointed('终点',1);
   const [start,end]=direction>0?[left,right]:[right,left];
   await page.mouse.move(start.x,start.y);
   await page.mouse.down();
   await page.mouse.move(end.x,end.y,{steps:15});
   await page.mouse.up();
   const {text,selection,raw}=await snap(),{anchor,head}=selection.ranges[selection.main];
   const first=text.indexOf('bolded')+1,last=text.indexOf('终点')+1;
   assert.deepEqual([anchor,head],direction>0?[first,last]:[last,first]);
   assert.equal(await copy(),text.slice(first,last));
   assert.equal(raw,mixed);
  }
 }

 const code='头部\r\n\r\n```js\r\nconst token = 42;\nconst again = 12;\r\n```\r\n\r\n尾部';
 await load(code);
 await mode(true);
 await jump(3);
 await page.keyboard.press('Meta+Alt+BracketLeft');
 await page.locator('.cm-foldPlaceholder').waitFor();
 await jump(3,2);
 for(let i=0;i<4;i++)await page.keyboard.press('Shift+ArrowDown');
 assert.match(await selected(),/const token = 42;\nconst again = 12;/);
 await page.waitForFunction(()=>document.querySelector('#word-count').textContent.includes('折叠内容'));
 const crossed=await selected();
 assert.equal(await copy(),crossed);
 await page.keyboard.press('ArrowLeft');
 assert.equal(await selected(),'');
 await jump(3);
 await page.keyboard.press('Meta+Alt+BracketRight');
 await page.locator('.cm-foldPlaceholder').waitFor({state:'hidden'});
 await page.keyboard.press('Shift+ArrowDown');
 assert.ok((await selected()).startsWith('```js'));
 await jump(1);
 await page.keyboard.press('Meta+Shift+ArrowDown');
 assert.equal(await copy(),code.replace(/\r\n/g,'\n'));

 const previews='前段\n\n| A | B |\n| --- | --- |\n| 一 | 二 |\n\n![图](preview.svg)\n\n结尾';
 await load(previews);
 await mode(false);
 await page.locator('.md-table-preview').waitFor();
 await page.locator('.md-image-preview').waitFor();
 await jump(1);
 await page.keyboard.press('Meta+Shift+ArrowDown');
 await page.waitForFunction(()=>{const label=document.querySelector('#word-count').textContent;return label.includes('表格')&&label.includes('图片');});
 assert.equal(await copy(),previews);
 await mode(true);
 await page.waitForFunction(()=>!document.querySelector('#word-count').textContent.includes('表格'));
 await mode(false);

 const stats='你好 Caféine 👩🏽‍💻\n多行 résumé';
 await load(stats);
 await jump(1);
 await page.keyboard.press('Shift+End');
 await page.waitForFunction(()=>document.querySelector('#word-count').textContent==='选区 3 字');
 await status.click();
 assert.match(await page.locator('#document-stats .selection-stats').textContent(),/3 字 · 10 字符 · 1 行/);
 await page.getByRole('button',{name:'关闭统计'}).click();
 await jump(1);
 await page.keyboard.press('Meta+Shift+ArrowDown');
 await page.waitForFunction(()=>document.querySelector('#word-count').textContent==='选区 6 字');
 await status.click();
 assert.match(await page.locator('#document-stats .selection-stats').textContent(),/6 字 · 18 字符 · 2 行/);
 await page.getByRole('button',{name:'关闭统计'}).click();
 assert.deepEqual(errors,[]);
 console.log('Selection boundary browser passed: word tokens, exact mixed-format drags, folded copy, preview coverage and Unicode counts');
}finally{await browser.close();}
