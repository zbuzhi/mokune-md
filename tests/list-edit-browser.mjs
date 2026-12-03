import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await browser.newPage({viewport:{width:840,height:660}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false,tabSize:2}));
  window.requests=[];
  window.webkit={messageHandlers:{mokune:{postMessage:message=>{
   window.requests.push(message);
   if(message.command==='copyDocumentText')setTimeout(()=>window.mokune.receive({type:'clipboardResult',id:message.id}),0);
  }}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=payload=>page.evaluate(payload=>window.mokune.receive(payload),payload);
 const action=action=>receive({type:'action',action});
 const command=commandID=>receive({type:'shortcutCommand',commandID});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const load=raw=>receive({type:'load',tabID:'a',name:'列表.md',raw,hasPath:true,replace:true});
 const jump=(line,column=1)=>receive({type:'action',action:'navigateLine',line,column});

 const original='\ufeff- 一\r\n- 二\n末尾';
 await load(original);
 await jump(1);
 await page.keyboard.press('Shift+ArrowDown');
 await page.keyboard.press('Shift+ArrowDown');
 await page.keyboard.press('Tab');
 assert.equal((await snap()).raw,'\ufeff  - 一\r\n  - 二\n末尾');
 assert.match(await page.locator('#editor-edit-status').textContent(),/第 1–2 行/);
 await page.keyboard.press('Shift+Tab');
 assert.equal((await snap()).raw,original);
 assert.match(await page.locator('#editor-edit-status').textContent(),/减少缩进/);

 const nested='- [x] 父级\n  - [x] 子项';
 await load(nested);
 await jump(2,99);
 await page.keyboard.press('Enter');
 assert.equal((await snap()).raw,nested+'\n  - [ ] ');
 await page.keyboard.press('Enter');
 assert.equal((await snap()).raw,nested+'\n- [ ] ');
 await action('undo');
 await action('undo');
 assert.equal((await snap()).raw,nested);

 const loose='- 第一\n\n- 第二';
 await load(loose);
 await jump(3,99);
 await page.keyboard.press('Enter');
 assert.equal((await snap()).raw,loose+'\n\n- ');
 const numbering='\ufeff3) 开头\r\n7) 中间\n8) 末尾\n\n```\n9) 代码\n2) 内容\n```';
 await load(numbering);
 await jump(1,3);
 await command('renumberOrderedList');
 assert.equal((await snap()).raw,numbering.replace('7) 中间','4) 中间').replace('8) 末尾','5) 末尾'));
 await action('undo');
 assert.equal((await snap()).raw,numbering);
 await action('reading');
 await command('renumberOrderedList');
 assert.equal((await snap()).raw,numbering);
 await action('reading');

 const markdown='\ufeff**选择正文**\r\n[链接](笔记.md)\n末行';
 await load(markdown);
 await jump(1);
 await page.keyboard.press('Meta+Shift+ArrowDown');
 await command('copySelectionMarkdown');
 const response=await page.evaluate(()=>window.requests.filter(m=>m.command==='copyDocumentText').at(-1)?.text);
 assert.equal(response,markdown.slice(1));
 assert.equal((await snap()).raw,markdown);
 assert.deepEqual(errors,[]);
 console.log('List editing browser passed: indentation ranges, nested task continuation, numbering and undo, code/read-only safeguards and exact selected Markdown');
}finally{await browser.close();}
