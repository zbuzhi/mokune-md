import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
try{
 const page=await browser.newPage({viewport:{width:800,height:650}}), errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  window.requests=[];
  window.webkit={messageHandlers:{mokune:{postMessage:message=>{
   window.requests.push(message);
   if(message.command==='versions'){
    const details=message.operation==='read'?{raw:window.historical}:{items:[{id:'one',date:'2026-10-24T00:00:00Z',bytes:40}]};
    setTimeout(()=>window.mokune.receive({type:'documentData',id:message.id,token:'doc',...details}),0);
   }
  }}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const receive=payload=>page.evaluate(payload=>window.mokune.receive(payload),payload);
 const action=action=>receive({type:'action',action});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const comparison=page.locator('#comparison');
 const backup=page.locator('#comparison-copy-restore');
 const status=comparison.locator('.comparison-status');
 async function preview(historical){
  await page.evaluate(raw=>window.historical=raw,historical);
  await action('versions');
  await page.getByRole('option').first().click();
  await comparison.waitFor({state:'visible'});
 }
 const load=raw=>receive({type:'load',tabID:'a',raw,name:'当前.md',hasPath:true,replace:true});
 const close=()=>page.getByRole('button',{name:'关闭比较'}).click();
 const current='\ufeff# 当前\r\n尾随空格  \n末行\r';
 await load(current);

 await preview(current.slice(1));
 assert.match(await comparison.locator('#comparison-note').textContent(),/正文一致.*BOM 不同/);
 assert.match(await comparison.locator('.comparison-format').first().textContent(),/^UTF-8 BOM/);
 assert.match(await comparison.locator('.comparison-format').last().textContent(),/^UTF-8 ·/);
 assert.equal(await comparison.locator('.comparison-ending').count(),0);
 await close();

 const changedEndings='\ufeff# 当前\n尾随空格  \r\n末行\r';
 await preview(changedEndings);
 assert.match(await comparison.locator('#comparison-note').textContent(),/2 处行尾不同，从第 1 行起/);
 assert.deepEqual(await comparison.locator('#comparison-left .comparison-ending').allTextContents(),['CRLF','LF']);
 await close();

 await preview(current.slice(0,-1));
 assert.match(await comparison.locator('.comparison-format').last().textContent(),/末尾无换行/);
 assert.match(await comparison.locator('#comparison-right .comparison-ending').textContent(),/无行尾/);
 await close();

 const manyLines=Array(2060).fill('内容').join('\n')+'\n';
 await load(manyLines);
 await preview(manyLines.slice(0,-1)+'\r\n');
 assert.match(await comparison.locator('#comparison-note').textContent(),/第 2060 行/);
 assert.equal(await comparison.locator('#comparison-right > div').count(),2000);
 await close();

 await load(current);
 await preview(changedEndings);
 async function copyAndReply(reply){
  const count=await page.evaluate(()=>window.requests.filter(m=>m.command==='copyBeforeVersionRestore').length);
  await backup.click();
  await page.waitForFunction(count=>window.requests.filter(m=>m.command==='copyBeforeVersionRestore').length>count,count);
  const request=await page.evaluate(()=>window.requests.filter(m=>m.command==='copyBeforeVersionRestore').at(-1));
  assert.equal(request.raw,current);
  assert.equal(request.token,'doc');
  assert.equal(request.tabID,'a');
  assert.equal(await comparison.locator('#comparison-restore').isDisabled(),true);
  assert.equal((await snap()).raw,current);
  await receive({type:'documentData',id:request.id,...reply});
 }
 await copyAndReply({cancelled:true});
 await status.getByText('已取消保存副本。').waitFor();
 await copyAndReply({error:'副本保存失败。'});
 await status.getByText('副本保存失败。').waitFor();
 await copyAndReply({});
 await comparison.waitFor({state:'hidden'});
 assert.equal((await snap()).raw,changedEndings);
 await action('undo');
 assert.equal((await snap()).raw,current);

 await preview(changedEndings);
 await page.keyboard.press('Alt+Enter');
 await comparison.waitFor({state:'hidden'});
 assert.equal((await snap()).raw,changedEndings);
 await action('undo');
 assert.equal((await snap()).raw,current);
 await action('reading');
 await preview(changedEndings);
 assert.equal(await comparison.locator('#comparison-restore').isVisible(),false);
 assert.equal(await backup.isVisible(),false);
 await close();
 assert.equal((await snap()).raw,current);
 assert.deepEqual(errors,[]);
 console.log('Version restore browser passed: BOM, mixed and final EOL, full-document format summary, copy cancellation/failure/success, direct restore, undo and read-only preview');
}finally{await browser.close();}
