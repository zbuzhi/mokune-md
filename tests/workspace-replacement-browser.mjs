import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {createTestPage} from './browser-page.mjs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
try{
 const page=await createTestPage(browser,{viewport:{width:1360,height:900}}),errors=[],checks=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));window.__messages=[];window.__held=[];window.__hold=false;window.__stale=false;
  window.__docs={a:{tabID:'a',name:'a.md',raw:'\ufeff# A\r\n\r\nneedle1 needle2  \r\n',hasPath:true,documentKey:'/notes/a.md'},b:{tabID:'b',name:'b.md',raw:'# B\nneedle1\n',hasPath:true,documentKey:'/notes/b.md'}};
  window.webkit={messageHandlers:{mokune:{postMessage:m=>{
   window.__messages.push(m);
   if(m.command==='searchWorkspace')setTimeout(()=>window.mokune.receive({type:'workspaceSearchResults',id:m.id,token:'workspace',items:[]}),5);
   if(m.command==='switchTab')setTimeout(()=>window.mokune.receive({type:'load',...window.__docs[m.id]}),5);
   if(m.command==='workspaceReplace'){
    const a=window.__docs.a.raw,b=window.__docs.b.raw,afterA=a.replaceAll('needle','item'),afterB=b.replaceAll('needle','item');
    const changes={a:[{from:5,to:12,insert:'item1'},{from:13,to:20,insert:'item2'}],b:[{from:4,to:11,insert:'item1'}]};
    let response={type:'workspaceReplaceResult',id:m.id};
    if(m.operation==='preview')response=m.query==='['?{...response,error:'正则表达式无效'}:{...response,planID:'plan-'+m.id,files:m.replacement==='noop'?[]:[{path:'a.md',count:2,unsaved:true,open:true},{path:'b.md',count:1,open:true}],canUndo:false};
    if(m.operation==='detail')response={...response,before:m.path==='a.md'?a:b,after:m.path==='a.md'?afterA:afterB,changes:m.path==='a.md'?changes.a:changes.b};
    if(m.operation==='apply'){
     if(window.__stale)response={...response,error:'文稿在预览后发生变化，请重新预览。',workspaceToken:'workspace',canUndo:false,issues:[{path:'a.md',reason:'磁盘已变化',line:3,column:2,canOpen:true},{path:'gone.md',reason:'已移出替换范围',line:1,column:1,canOpen:false}]};
     else if(window.__writeFailure)response={...response,error:'批量写入失败，本次已完成的写入已回退。',workspaceToken:'workspace',canUndo:true,issues:[{path:'b.md',reason:'写入未完成',line:2,column:1,canOpen:true}]};
     else{window.__applied=m.paths;response={...response,fileCount:m.paths.length,count:m.paths.includes('a.md')?2:1,canUndo:true,updates:m.paths.map(path=>path==='a.md'?{tabID:'a',before:a,after:afterA,savedRaw:a,revision:1,changes:changes.a}:{tabID:'b',before:b,after:afterB,savedRaw:b,revision:1,changes:changes.b})};}
    }
    if(m.operation==='undo')response={...response,fileCount:window.__applied.length,canUndo:false,updates:window.__applied.map(path=>path==='a.md'?{tabID:'a',before:afterA,after:a,savedRaw:a,revision:2,changes:[{from:5,to:10,insert:'needle1'},{from:11,to:16,insert:'needle2'}]}:{tabID:'b',before:afterB,after:b,savedRaw:b,revision:2,changes:[{from:4,to:9,insert:'needle1'}]})};
    if(window.__hold&&m.operation==='preview')window.__held.push(response);else setTimeout(()=>window.mokune.receive(response),10);
   }
  }}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');await page.waitForFunction(()=>window.mokune);
 await page.evaluate(()=>{window.mokune.receive({type:'load',...window.__docs.a});window.mokune.receive({type:'load',...window.__docs.b});window.mokune.receive({type:'load',...window.__docs.a});window.mokune.receive({type:'tabs',active:'a',canReopen:true,items:[{id:'a',name:'a.md'},{id:'b',name:'b.md'}]});window.mokune.receive({type:'workspace',token:'workspace',name:'写作笔记',children:[]});});
 const action=action=>page.evaluate(action=>window.mokune.receive({type:'action',action}),action),snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const original=await snap();await page.getByRole('button',{name:'恢复关闭的标签',exact:true}).click();assert.ok(await page.evaluate(()=>window.__messages.some(m=>m.command==='reopenClosedTab')));await page.locator('.cm-content').dispatchEvent('compositionstart');const beforeCount=await page.evaluate(()=>window.__messages.length);await action('reopenClosedTab');assert.equal(await page.evaluate(()=>window.__messages.length),beforeCount);await page.locator('.cm-content').dispatchEvent('compositionend');await page.waitForTimeout(80);checks.push('reopen button dispatches synchronized restore and respects Chinese composition');
 await page.keyboard.press('Meta+Shift+f');await page.getByRole('searchbox',{name:'全局查找内容'}).fill('needle(\\d)');await page.getByRole('button',{name:'正则表达式',exact:true}).click();await page.locator('.workspace-search-rules summary').click();await page.getByRole('textbox',{name:'包含文件规则'}).fill('**/*.md');await page.getByRole('textbox',{name:'排除文件规则'}).fill('archive/**, *.bak.md');await page.waitForFunction(()=>window.__messages.some(m=>m.command==='searchWorkspace'&&m.regularExpression&&m.include==='**/*.md'&&m.exclude==='archive/**, *.bak.md'));checks.push('regex/include/exclude options reach native together');
 await page.locator('.workspace-search-replace summary').click();await page.getByRole('textbox',{name:'替换内容',exact:true}).fill('item$1\n第二行');await page.getByRole('textbox',{name:'替换内容',exact:true}).press('ArrowDown');assert.equal(await page.getByRole('textbox',{name:'替换内容',exact:true}).evaluate(el=>el===document.activeElement),true);await page.getByRole('textbox',{name:'替换内容',exact:true}).fill('item$1');await page.getByRole('button',{name:'预览替换…',exact:true}).click();await page.locator('.replacement-file').nth(1).waitFor();await page.locator('#workspace-replacement [data-before] mark').waitFor();assert.equal((await snap()).raw,original.raw);assert.equal(await page.locator('#workspace-replacement [data-before] mark').textContent(),'needle1');assert.equal(await page.locator('#workspace-replacement [data-after] mark').textContent(),'item1');checks.push('preview shows exact before/after and leaves source unchanged');
 await page.getByRole('button',{name:'下一处预览修改'}).click();assert.equal(await page.locator('#workspace-replacement [data-before] mark').textContent(),'needle2');await page.getByRole('checkbox',{name:'选择 b.md',exact:true}).uncheck();await page.getByRole('button',{name:'应用所选替换',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.replacement-status').textContent.includes('已替换 1 个文件'));assert.deepEqual(await page.evaluate(()=>window.__applied),['a.md']);assert.equal((await snap()).raw,original.raw.replaceAll('needle','item'));checks.push('per-match navigation and explicit file selection control the applied batch');
 await page.getByRole('button',{name:'撤销上次跨文件替换',exact:true}).last().click();await page.waitForFunction(()=>document.querySelector('.replacement-status').textContent.includes('已撤销'));assert.equal((await snap()).raw,original.raw);await page.getByRole('button',{name:'关闭替换预览'}).click();await action('undo');assert.equal((await snap()).raw,original.raw.replaceAll('needle','item'));await action('undo');assert.equal((await snap()).raw,original.raw);checks.push('group undo and ordinary editor undo retain exact BOM/CRLF and history');
 await action('workspaceReplace');await page.getByRole('button',{name:'预览替换…',exact:true}).click();await page.locator('.replacement-file').nth(1).waitFor();const replacement=page.getByRole('textbox',{name:'预览替换内容'});await replacement.dispatchEvent('compositionstart');await replacement.fill('中文$1');await replacement.press('Escape');assert.equal(await page.locator('#workspace-replacement').evaluate(el=>el.open),true);assert.equal(await page.getByRole('button',{name:'应用所选替换',exact:true}).isDisabled(),true);await replacement.dispatchEvent('compositionend');await page.getByRole('button',{name:'重新预览',exact:true}).click();await page.locator('.replacement-file').nth(1).waitFor();assert.equal(await page.getByRole('button',{name:'应用所选替换',exact:true}).isEnabled(),true);checks.push('Chinese replacement composition blocks applying and closing, then requires a fresh preview');
 await page.evaluate(()=>window.__stale=true);await page.getByRole('button',{name:'应用所选替换',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.replacement-status').textContent.includes('重新预览'));assert.equal((await snap()).raw,original.raw);assert.equal(await page.getByRole('button',{name:'应用所选替换',exact:true}).isDisabled(),true);await page.evaluate(()=>window.__stale=false);checks.push('stale plans disable apply and preserve all editor bytes');
 await page.evaluate(()=>window.__hold=true);await page.getByRole('button',{name:'重新预览',exact:true}).click();await page.waitForFunction(()=>window.__held.length===1);await replacement.fill('new');assert.equal(await page.getByRole('button',{name:'重新预览',exact:true}).isEnabled(),true);await page.getByRole('button',{name:'重新预览',exact:true}).click();await page.waitForFunction(()=>window.__held.length===2);await page.evaluate(()=>{window.mokune.receive(window.__held.pop());window.mokune.receive(window.__held.pop());window.__hold=false;});await page.locator('.replacement-file').nth(1).waitFor();checks.push('editing during an async preview allows retry and ignores late responses');
 await replacement.fill('noop');await page.getByRole('button',{name:'重新预览',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.replacement-status').textContent.includes('没有需要修改'));assert.equal(await page.getByRole('button',{name:'应用所选替换',exact:true}).isDisabled(),true);await replacement.fill('item$1');await page.getByRole('button',{name:'重新预览',exact:true}).click();await page.locator('.replacement-file').nth(1).waitFor();await page.locator('#workspace-replacement [data-before] mark').waitFor();await mkdir('output',{recursive:true});await page.screenshot({path:'output/workspace-replacement-light.png'});await page.getByRole('button',{name:'关闭替换预览'}).click();
 await page.setViewportSize({width:880,height:640});await page.locator('#appearance-toggle').click();await page.locator('[data-theme=graphite]').click();await page.locator('#appearance-close').click();await action('workspaceReplace');await page.getByRole('button',{name:'预览替换…',exact:true}).click();await page.locator('.replacement-file').nth(1).waitFor();await page.locator('#workspace-replacement [data-before] mark').waitFor();const fits=await page.locator('#workspace-replacement').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth;});assert.ok(fits);await page.screenshot({path:'output/workspace-replacement-dark-narrow.png'});checks.push('empty plans are explicit and light/dark preview layouts fit narrow windows');
 await page.evaluate(()=>window.__writeFailure=true);
 await page.getByRole('button',{name:'应用所选替换',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.replacement-status').textContent.includes('已回退'));
 assert.equal((await snap()).raw,original.raw);
 assert.equal(await page.locator('.replacement-issues button').textContent(),'b.md');
 assert.equal(await page.locator('#workspace-replacement [data-undo]').isVisible(),true);
 assert.equal(await page.locator('#workspace-replacement [data-apply]').isDisabled(),true);
 checks.push('write failure keeps editor bytes and previous undo, names failed file, and requires a fresh preview');
 await page.evaluate(()=>{window.__writeFailure=false;window.__stale=true;});
 await page.getByRole('button',{name:'重新预览',exact:true}).click();
 await page.locator('.replacement-file').nth(1).waitFor();
 await page.getByRole('button',{name:'应用所选替换',exact:true}).click();
 await page.locator('.replacement-issues').waitFor();
 assert.equal(await page.getByRole('button',{name:'gone.md',exact:true}).isDisabled(),true);
 await page.getByRole('button',{name:'a.md',exact:true}).click();
 await page.locator('#workspace-replacement').waitFor({state:'hidden'});
 const review=await page.evaluate(()=>window.__messages.filter(m=>m.command==='openWorkspaceFile').at(-1));
 assert.deepEqual([review.path,review.line,review.column,review.workspaceToken],['a.md',3,2,'workspace']);
 checks.push('review opens the identified document at its preview position and removed files cannot be opened');
 assert.deepEqual(errors,[]);await writeFile('output/workspace-replacement-browser-checks.json',JSON.stringify({passed:true,checks,errors},null,2));console.log(`Workspace replacement browser checks passed: ${checks.length}`);
}finally{await browser.close();}
