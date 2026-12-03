import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false,tabSize:4}));
  window.messages=[];
  window.webkit={messageHandlers:{mokune:{postMessage:message=>window.messages.push(message)}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=payload=>page.evaluate(payload=>window.mokune.receive(payload),payload);
 const action=action=>receive({type:'action',action});
 const snapshot=()=>page.evaluate(()=>window.mokune.snapshot());
 const status=page.locator('#save-status');
 async function load(raw,restricted=false) {
  await receive({type:'load',tabID:'a',name:'缩进.md',raw,hasPath:true,documentKey:'/notes/缩进.md',replace:true,fileWriteRestricted:restricted});
 }
 async function paste(value){
  await page.evaluate(value=>{
   const data=new DataTransfer();
   data.setData('text/plain',value);
   document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },value);
 }
 const list='\ufeff# 列表\r\n  \r\n尾部  \n';
 await load(list,true);
 assert.equal(await status.textContent(),'文件不可写');
 assert.equal(await page.locator('#save-restricted-copy').isVisible(),true);
 assert.equal(await page.locator('.cm-content').evaluate(node=>node.isContentEditable),true);
 await page.locator('#save-restricted-copy').click();
 assert.ok(await page.evaluate(()=>window.messages.some(m=>m.command==='saveAs')));
 const pending=await page.evaluate(()=>window.messages.find(m=>m.command==='saveAs'));
 await receive({type:'saveCancelled',tabID:'a',revision:pending.revision});
 await receive({type:'action',action:'navigateLine',line:2,column:3});
 await paste('    - 中文\r\n      - 子项  \r\n\r\n    - 结尾');
 assert.equal((await snapshot()).raw,'\ufeff# 列表\r\n  - 中文\r\n    - 子项  \r\n\r\n  - 结尾\r\n尾部  \n');
 assert.equal(await status.textContent(),'文件不可写 · 未保存');
 await action('undo');
 assert.equal((await snapshot()).raw,list);
 await action('redo');
 assert.match((await snapshot()).raw,/    - 子项/);
 await action('undo');

 await receive({type:'fileWriteAccess',tabID:'a',restricted:false});
 await action('reading');
 assert.equal(await status.textContent(),'阅读模式');
 assert.equal(await page.locator('#save-restricted-copy').isVisible(),false);
 await paste('X\nY');
 assert.equal((await snapshot()).raw,list);
 await action('save');
 assert.ok(await page.evaluate(()=>window.messages.some(m=>m.command==='save')));
 await action('reading');
 await action('source');

 const code='\`\`\`python\n    \n\`\`\`\n';
 await load(code);
 await receive({type:'action',action:'navigateLine',line:2,column:5});
 await paste('\tif flag:\n\t\tprint("中文")\n\treturn');
 assert.equal((await snapshot()).raw,'\`\`\`python\n    if flag:\n    \tprint("中文")\n    return\n\`\`\`\n');
 await action('undo');
 assert.equal((await snapshot()).raw,code);
 await page.evaluate(()=>{
  const transfer=new DataTransfer();
  transfer.items.add(new File([new Uint8Array([1,2,3])],'中文.png',{type:'image/png'}));
  document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
 });
 await page.waitForFunction(()=>window.messages.some(m=>m.command==='importImageData'));
 assert.equal((await snapshot()).raw,code);
 assert.deepEqual(errors,[]);
 console.log('Paste and save feedback browser checks passed: list and code indentation, formatting and undo, permission and reading states, Save As and save shortcuts');
}finally{await browser.close();}
