import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
try{
 const page=await browser.newPage({viewport:{width:1380,height:900}}),errors=[],checks=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.__messages=[];window.__pending=[];window.__token='token-a';window.__stale=false;
  const item=i=>({path:'docs/book.md',name:'book.md',line:i+1,column:1,length:6,snippet:'needle '+i,matchStart:0,matchLength:6});
  window.webkit={messageHandlers:{mokune:{postMessage:m=>{
   window.__messages.push(m);
   if(m.command==='copyDocumentText')setTimeout(()=>window.mokune.receive({type:'clipboardResult',id:m.id}),0);
   if(m.command==='searchWorkspace'){
    if(m.regularExpression&&m.query==='['){
     setTimeout(()=>window.mokune.receive({type:'workspaceSearchResults',id:m.id,error:'正则表达式无效',errorKind:'pattern'}),30);return;
    }
    if(m.query==='slow'&&!m.sessionID||m.query==='old'){window.__pending.push(m);return;}
    if(m.query==='stale'&&m.sessionID&&!window.__stale){window.__stale=true;setTimeout(()=>window.mokune.receive({type:'workspaceSearchResults',id:m.id,error:'搜索已变化',stale:true}),10);return;}
    let start=m.sessionID?Number(m.sessionID.split(':')[1]||0):0;
    if(m.query==='stale')start=m.sessionID?200:0;
    const count=m.query==='zero-results'?0:['needle','stale','long-context'].includes(m.query)?450:3,end=Math.min(start+200,count);
    const items=Array.from({length:end-start},(_,i)=>item(i+start));
    if(m.query==='long-context')for(const row of items)Object.assign(row,{path:'文档/复杂路径.md',column:9,snippet:'needle '+('较长的匹配附近文字 '.repeat(15)),context:'较早的内容 needle 较晚的内容'});
    const response={type:'workspaceSearchResults',id:m.id,token:window.__token,sessionID:'session:'+end,items,hasMore:end<count,found:end,scanned:20,total:1000};
    setTimeout(()=>window.mokune.receive({type:'workspaceSearchProgress',clientID:m.clientID,token:window.__token,phase:'searching',scanned:20,total:1000}),5);
    setTimeout(()=>window.mokune.receive(response),30);
   }
   if(m.command==='cancelWorkspaceSearch'){
    const pending=window.__pending.find(p=>p.clientID===m.clientID);
    if(pending&&pending.query==='slow')setTimeout(()=>window.mokune.receive({type:'workspaceSearchResults',id:pending.id,token:window.__token,sessionID:'stopped:0',items:[],stopped:true,hasMore:true,found:0}),20);
   }
  }}}};
 });
 async function init(token='token-a',id='workspace-a'){
  await page.evaluate(({token,id})=>{window.__token=token;window.mokune.receive({type:'load',tabID:'library',raw:'# Search\nunchanged document',name:'book.md',hasPath:true});window.mokune.receive({type:'workspace',token,workspaceID:id,name:'文档库',children:[],currentPath:null});window.mokune.receive({type:'action',action:'workspaceSearch'});},{token,id});
 }
 await page.goto('http://127.0.0.1:4173/dist/web/');await page.waitForFunction(()=>window.mokune);await init();
 const input=page.locator('#workspace-search-input'),status=page.locator('.workspace-search-status'),rows=page.locator('.workspace-search-result'),next=page.locator('#workspace-search [data-next]'),previous=page.locator('#workspace-search [data-previous]'),history=page.locator('.workspace-search-history');
 await input.fill('needle');await rows.nth(199).waitFor();assert.equal(await rows.count(),200);assert.equal(await page.locator('[data-page]').textContent(),'第 1 页');
 await page.locator('.workspace-search-group summary').click();await input.press('Alt+PageDown');await page.waitForFunction(()=>document.querySelector('[data-page]').textContent==='第 2 页');assert.equal(await rows.count(),200);assert.match(await rows.first().textContent(),/201:1/);await page.locator('.workspace-search-results').evaluate(e=>e.scrollTop=140);await previous.click();assert.equal(await page.locator('.workspace-search-group').evaluate(e=>e.open),false);await page.locator('.workspace-search-group summary').click();await next.click();assert.ok(await page.locator('.workspace-search-results').evaluate(e=>e.scrollTop)>=100);await next.click();await page.waitForFunction(()=>document.querySelector('[data-page]').textContent==='第 3 页');assert.equal(await rows.count(),50);assert.equal(await page.locator('.workspace-search-results').evaluate(e=>e.scrollTop),0);assert.equal(await next.isDisabled(),true);assert.match(await status.textContent(),/450.*第 3 页，共 3 页/);assert.equal(await input.evaluate(node=>node===document.activeElement),true);checks.push('450 matches remain reachable in bounded 200-row pages, with prior collapse state retained');
 await input.fill('slow');await page.getByRole('button',{name:'停止搜索',exact:true}).waitFor();const pending=await page.evaluate(()=>window.__pending.at(-1));await page.evaluate(m=>window.mokune.receive({type:'workspaceSearchProgress',clientID:m.clientID,token:'token-a',phase:'indexing',scanned:10500,total:0}),pending);assert.match(await status.textContent(),/10500/);
 await input.press('End');await input.press('ArrowLeft');assert.equal(await input.evaluate(e=>e.selectionStart),3);await page.getByRole('button',{name:'停止搜索',exact:true}).click();await page.getByRole('button',{name:'刷新搜索结果',exact:true}).waitFor();assert.match(await status.textContent(),/已停止/);assert.equal(await next.isEnabled(),true);await next.click();await rows.nth(2).waitFor();const continued=await page.evaluate(()=>window.__messages.filter(m=>m.command==='searchWorkspace').at(-1));assert.equal(continued.sessionID,'stopped:0');assert.equal(await page.locator('[data-page]').textContent(),'第 1 页');checks.push('live indexing progress, immediate typing, stop and explicit continuation');
 await input.fill('old');await page.waitForFunction(()=>window.__pending.some(m=>m.query==='old'));const old=await page.evaluate(()=>window.__pending.find(m=>m.query==='old'));await input.fill('new');await rows.nth(2).waitFor();await page.evaluate(m=>{window.mokune.receive({type:'workspaceSearchProgress',clientID:m.clientID,token:'token-a',phase:'indexing',scanned:999999});window.mokune.receive({type:'workspaceSearchResults',id:m.id,token:'token-a',items:[],hasMore:true});},old);assert.equal(await rows.count(),3);assert.doesNotMatch(await status.textContent(),/999999/);checks.push('superseded progress/results cannot overwrite a newer query');
 await input.fill('stale');await rows.nth(199).waitFor();await next.click();await page.waitForFunction(()=>window.__stale&&document.querySelector('[data-page]').textContent==='第 1 页'&&document.querySelector('.workspace-search-results').getAttribute('aria-busy')==='false');assert.equal(await rows.count(),200);checks.push('stale continuation restarts safely without mixing pages');
 await input.fill('needle');await rows.nth(199).waitFor();for(const label of ['区分大小写','全词匹配','正则表达式'])await page.getByRole('button',{name:label,exact:true}).click();await page.locator('.workspace-search-rules summary').click();await page.getByRole('searchbox',{name:'筛选文件路径'}).fill('docs/');await page.getByRole('textbox',{name:'包含文件规则'}).fill('**/*.md');await page.getByRole('textbox',{name:'排除文件规则'}).fill('archive/');await page.waitForTimeout(350);await rows.first().click();
 await page.keyboard.press('Meta+Shift+f');await input.fill('other');for(const label of ['区分大小写','全词匹配','正则表达式'])await page.getByRole('button',{name:label,exact:true}).click();for(const field of ['筛选文件路径','包含文件规则','排除文件规则'])await page.getByLabel(field,{exact:true}).fill('');await page.waitForTimeout(350);
 await page.getByRole('button',{name:'搜索历史',exact:true}).click();await history.waitFor({state:'visible'});const restore=history.locator('.search-history-restore').filter({has:page.locator('strong',{hasText:/^needle$/})}).first();await restore.click();await page.waitForTimeout(300);assert.equal(await input.inputValue(),'needle');for(const label of ['区分大小写','全词匹配','正则表达式'])assert.equal(await page.getByRole('button',{name:label,exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await page.getByLabel('排除文件规则',{exact:true}).inputValue(),'archive/');checks.push('history restores query and every flag/range without touching replacement text');
 await input.press('Alt+ArrowDown');await history.waitFor({state:'visible'});assert.equal(await page.evaluate(()=>document.activeElement.className),'search-history-restore');await page.keyboard.press('Escape');assert.equal(await history.isVisible(),false);assert.equal(await input.evaluate(e=>e===document.activeElement),true);checks.push('keyboard history access and Escape return focus to search');
 await page.waitForTimeout(900);await page.reload();await page.waitForFunction(()=>window.mokune);await init('token-after-restart');await page.getByRole('button',{name:'搜索历史',exact:true}).click();assert.ok(await history.locator('.search-history-restore').count()>0);checks.push('stable workspace identity retains history after reload and native token renewal');
 await page.evaluate(()=>{window.__token='token-b';window.mokune.receive({type:'workspace',token:'token-b',workspaceID:'workspace-b',name:'另一文档库',children:[]});});await page.getByRole('button',{name:'搜索历史',exact:true}).click();assert.match(await history.textContent(),/暂无搜索历史/);await page.keyboard.press('Escape');await page.evaluate(()=>{window.__token='token-c';window.mokune.receive({type:'workspace',token:'token-c',workspaceID:'workspace-a',name:'文档库',children:[]});});await page.getByRole('button',{name:'搜索历史',exact:true}).click();const count=await history.locator('.search-history-restore').count();await history.locator('.search-history-remove').first().click();assert.equal(await history.locator('.search-history-restore').count(),count-1);if(await history.locator('.search-history-clear').count())await history.locator('.search-history-clear').click();assert.match(await history.textContent(),/暂无搜索历史/);checks.push('workspace isolation, per-entry deletion and per-workspace clear');
 await page.keyboard.press('Escape');await input.dispatchEvent('compositionstart');await input.fill('候选');const before=await page.evaluate(()=>window.__messages.filter(m=>m.command==='searchWorkspace').length);await page.waitForTimeout(250);assert.equal(await page.evaluate(()=>window.__messages.filter(m=>m.command==='searchWorkspace').length),before);await input.dispatchEvent('compositionend');await rows.nth(2).waitFor();checks.push('IME candidate input starts only the final search');
 await page.setViewportSize({width:880,height:640});await page.keyboard.press('Meta+Shift+f');await page.locator('.workspace-search-rules').evaluate(e=>e.open=false);await input.fill('needle');await rows.nth(199).waitFor();await page.waitForTimeout(900);await page.getByRole('button',{name:'搜索历史',exact:true}).click();assert.equal(await page.locator('#workspace-search').evaluate(e=>e.scrollWidth<=e.clientWidth),true);assert.equal(await history.evaluate(e=>e.scrollWidth<=e.clientWidth),true);await mkdir('output',{recursive:true});await page.screenshot({path:'output/library-search-compact.png'});checks.push('compact history and paging fit a narrow window');
 await page.getByRole('button',{name:'关闭全局查找',exact:true}).click();await page.evaluate(()=>window.mokune.receive({type:'action',action:'appearance'}));await page.locator('[data-theme=graphite]').click();await page.locator('#appearance-close').click();await page.keyboard.press('Meta+Shift+f');await page.getByRole('button',{name:'搜索历史',exact:true}).click();await page.screenshot({path:'output/library-search-dark.png'});assert.equal(await history.evaluate(e=>e.scrollWidth<=e.clientWidth),true);checks.push('history and paging inherit the dark theme');

 const pin=history.getByRole('button',{name:'固定搜索 needle',exact:true}).first();
 await pin.click();assert.equal(await pin.getAttribute('aria-pressed'),'true');
 assert.equal(await pin.evaluate(node=>node===document.activeElement),true);
 await page.reload();await page.waitForFunction(()=>window.mokune);await init('token-with-pin');
 await input.press('Alt+ArrowDown');assert.equal(await pin.getAttribute('aria-pressed'),'true');
 await pin.click();assert.equal(await history.locator('.search-history-pin[aria-pressed=true]').count(),0);
 await page.keyboard.press('Escape');checks.push('history entries can be pinned and unpinned with focus preserved across rerenders and persistence');

 const rules=page.locator('.workspace-search-rules');
 await rules.evaluate(details=>details.open=true);
 await page.getByLabel('筛选文件路径',{exact:true}).fill('复杂路径');
 await page.getByLabel('包含文件规则',{exact:true}).fill('**/*.md, docs/**');
 await page.getByLabel('排除文件规则',{exact:true}).fill('archive/, *.bak.md');
 await rules.evaluate(details=>details.open=false);
 const chips=page.getByRole('group',{name:'生效的搜索筛选'});
 assert.equal(await chips.getByRole('button').count(),5);
 await chips.getByRole('button',{name:'清除包含 docs/**',exact:true}).click();
 await chips.getByRole('button',{name:'清除排除 archive/',exact:true}).click();
 await input.fill('long-context');await rows.nth(199).waitFor();
 const activeOptions=await page.evaluate(()=>window.__messages.filter(m=>m.command==='searchWorkspace').at(-1));
 assert.equal(activeOptions.pathFilter,'复杂路径');assert.equal(activeOptions.include,'**/*.md');assert.equal(activeOptions.exclude,'*.bak.md');
 assert.equal(await chips.getByRole('button').count(),3);
 checks.push('collapsed filters show individual rules and clearing a chip preserves every neighboring rule');

 assert.match(await rows.first().getAttribute('title'),/^文档\/复杂路径\.md:1:9\n较早的内容 needle 较晚的内容$/);
 assert.equal(await rows.first().locator('mark').textContent(),'needle');
 assert.match(await rows.first().getAttribute('aria-label'),/^文档\/复杂路径\.md，第 1 行，第 9 列，needle/);
 await rows.first().focus();await page.keyboard.press('Tab');
 const copy=page.getByRole('button',{name:'复制匹配位置 文档/复杂路径.md:1:9',exact:true});
 assert.equal(await copy.evaluate(node=>node===document.activeElement),true);
 await page.keyboard.press('Enter');await status.getByText('已复制 文档/复杂路径.md:1:9').waitFor();
 assert.equal(await page.evaluate(()=>window.__messages.findLast(m=>m.command==='copyDocumentText').text),'文档/复杂路径.md:1:9');
 assert.equal(await input.isVisible(),true);
 checks.push('long match context and keyboard clipboard action preserve the search dialog');

 const results=page.locator('.workspace-search-results');
 const scroll=async(x,y)=>results.evaluate((node,{x,y})=>{node.scrollLeft=x;node.scrollTop=y;return [node.scrollLeft,node.scrollTop];},{x,y});
 assert.deepEqual(await scroll(128,180),[128,180]);
 await next.click();await page.waitForFunction(()=>document.querySelector('[data-page]').textContent==='第 2 页');
 assert.deepEqual(await scroll(196,264),[196,264]);
 await previous.click();assert.deepEqual(await results.evaluate(node=>[node.scrollLeft,node.scrollTop]),[128,180]);
 await next.click();assert.deepEqual(await results.evaluate(node=>[node.scrollLeft,node.scrollTop]),[196,264]);
 assert.equal(await page.locator('#workspace-search').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
 await scroll(0,0);await page.locator('#workspace-search').screenshot({path:'output/library-search-p1.png'});
 checks.push('page navigation independently retains both scroll axes while long results stay inside the dialog');

 await page.getByRole('button',{name:'正则表达式',exact:true}).click();await input.fill('[');
 await status.getByText(/字符组缺少右方括号/).waitFor();assert.equal(await input.getAttribute('aria-invalid'),'true');
 await input.fill('zero-results');await status.getByText('没有匹配内容').waitFor();assert.equal(await input.getAttribute('aria-invalid'),null);
 checks.push('native regexp errors have a distinct accessible diagnosis, and correction automatically runs a zero-result search');
 assert.deepEqual(errors,[]);await writeFile('output/library-search-checks.json',JSON.stringify({passed:true,checks,errors},null,2));console.log(`Library search browser checks passed: ${checks.length}`);
}finally{await browser.close();}
