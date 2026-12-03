import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));
  window.requests=[];
  window.plain='    中文\r\n      第二行  ';
  window.webkit={messageHandlers:{mokune:{postMessage:message=>{
   window.requests.push(message);
   if(message.command==='readPlainClipboard'&&!window.pauseClipboard){
    setTimeout(()=>window.mokune.receive({type:'clipboardResult',id:message.id,text:window.plain}),0);
   }
   if(message.command==='copyDocumentText'){
    setTimeout(()=>window.mokune.receive({type:'clipboardResult',id:message.id}),0);
   }
  }}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=payload=>page.evaluate(payload=>window.mokune.receive(payload),payload);
 const action=action=>receive({type:'action',action});
 const command=commandID=>receive({type:'shortcutCommand',commandID});
 const snapshot=()=>page.evaluate(()=>window.mokune.snapshot());
 const load=raw=>receive({type:'load',tabID:'a',name:'测试.md',raw,hasPath:true,replace:true});
 const jump=(line,column=1)=>receive({type:'action',action:'navigateLine',line,column});

 const original='\ufeff# 原文\r\n  \r\n尾部\n';
 await load(original);
 await jump(2,3);
 await page.keyboard.press('Meta+Alt+Shift+v');
 await page.waitForFunction(()=>window.mokune.snapshot().raw.includes('第二行'));
 assert.equal((await snapshot()).raw,'\ufeff# 原文\r\n  中文\r\n    第二行  \r\n尾部\n');
 await action('undo');
 assert.equal((await snapshot()).raw,original);

 await page.evaluate(()=>window.plain='纯文本');
 await action('find');
 const find=page.getByRole('textbox',{name:'查找',exact:true});
 await find.focus();
 await page.keyboard.press('Meta+Alt+Shift+v');
 await page.waitForFunction(()=>document.activeElement.value==='纯文本');
 assert.equal((await snapshot()).raw,original);
 await page.getByRole('button',{name:'关闭查找',exact:true}).click();

 await page.evaluate(()=>window.pauseClipboard=true);
 await jump(2,3);
 await command('pasteMatchingStyle');
 await jump(3);
 await page.evaluate(()=>{
  const request=window.requests.filter(message=>message.command==='readPlainClipboard').at(-1);
  window.mokune.receive({type:'clipboardResult',id:request.id,text:'过期的内容'});
 });
 assert.equal((await snapshot()).raw,original);

 const raw='\ufeff一\r\n中文  \n三\r末行';
 await load(raw);
 await jump(2,2);
 await command('copyCurrentLine');
 const copied=await page.evaluate(()=>window.requests.filter(message=>message.command==='copyDocumentText').at(-1).text);
 assert.equal(copied,'中文  \n');
 assert.equal((await snapshot()).raw,raw);
 const ordinaryCopy=()=>page.evaluate(()=>{
  const editor=document.querySelector('.cm-content'),data=new DataTransfer();
  editor.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
  return data.getData('text/plain');
 });
 assert.equal(await ordinaryCopy(),'中文  ');
 await page.keyboard.press('Shift+ArrowRight');
 assert.equal(await ordinaryCopy(),'文');
 await jump(2,2);

 await page.keyboard.press('Alt+ArrowUp');
 assert.equal((await snapshot()).raw,'\ufeff中文  \n一\r\n三\r末行');
 assert.equal((await snapshot()).selection.ranges[0].head,1);
 await page.keyboard.press('Alt+ArrowDown');
 assert.equal((await snapshot()).raw,raw);
 await action('undo');
 assert.equal((await snapshot()).raw,'\ufeff中文  \n一\r\n三\r末行');
 await action('undo');
 assert.equal((await snapshot()).raw,raw);

 await action('reading');
 const blocked=await snapshot();
 await command('moveSelectedLinesDown');
 await command('pasteMatchingStyle');
 assert.deepEqual(await snapshot(),blocked);
 await command('copyCurrentLine');
 assert.equal(await page.evaluate(()=>window.requests.filter(message=>message.command==='copyDocumentText').length),2);
 await action('commands');
 await page.locator('#utility-input').fill('复制当前行');
 await page.getByRole('option',{name:/复制当前行/}).click();
 assert.equal(await page.evaluate(()=>window.requests.filter(message=>message.command==='copyDocumentText').length),3);
 assert.deepEqual(errors,[]);
 console.log('Line editing browser passed: keyboard and field paste, stale clipboard response, explicit/ordinary copy, both line moves, undo and reading mode');
}finally{await browser.close();}
