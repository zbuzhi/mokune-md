import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createTestPage} from './browser-page.mjs';
import {createFileSearch,quickOpenPaths} from '../src/web/utility-model.mjs';

const files=Array.from({length:10000},(_,i)=>{
 const name=i%47?`项目 ${i}.md`:'主页.md';
 return {path:`文稿库/${i%85}/资料 ${i%130}/${name}`,name};
}).reverse();
const prepared=performance.now();
const labels=quickOpenPaths(files),find=createFileSearch(files);
const prepareMs=performance.now()-prepared;
const started=performance.now();
assert.deepEqual(['','项目','主页','资料 12','项目 999','xm99'].map(query=>find(query).length),[10000,9787,213,1254,19,0]);
const searchMs=performance.now()-started;
assert.equal(labels.size,213);

const executablePath=process.env.CHROME_EXECUTABLE;
const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
try{
 const page=await createTestPage(browser,{viewport:{width:1380,height:960}});
 page.setDefaultTimeout(9500);
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  window.__messages=[];window.__treeUpdate=false;
  const rows=Array.from({length:80},(_,i)=>({id:`guides/${String(i).padStart(2,'0')}.md`,name:`${i}.md`,kind:'file'}));
  window.webkit={messageHandlers:{mokune:{postMessage:message=>{
   window.__messages.push(message);
   if(message.command==='queryWorkspaceFiles')queueMicrotask(()=>window.mokune.receive({type:'workspaceFiles',id:message.id,token:'qa',items:window.__files}));
   if(message.command==='readDirectory')queueMicrotask(()=>window.mokune.receive({type:'directoryChildren',id:message.id,path:message.path,children:window.__treeUpdate?rows.slice(1):rows}));
  }}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 await page.evaluate(files=>{
  window.__files=files;
  window.mokune.receive({type:'load',raw:'# 响应测试',tabID:'initial',name:'响应测试.md'});
 },files);
 const action=action=>page.evaluate(action=>window.mokune.receive({type:'action',action}),action);
 await action('quickOpen');
 const quick=page.locator('#utility-input'),results=page.locator('#utility-results');
 await results.locator('button').nth(49).waitFor();
 const timing=await page.evaluate(async()=>{
  const input=document.querySelector('#utility-input'),result=document.querySelector('#utility-results');
  const start=performance.now();
  return new Promise(resolve=>{
   const observe=new MutationObserver(()=>{
    if(result.firstElementChild?.querySelector('strong')?.textContent!=='项目 999.md')return;
    observe.disconnect();
    const dom=performance.now()-start;
    requestAnimationFrame(()=>resolve({rows:result.children.length,inputToRowsMs:dom,inputToFrameMs:performance.now()-start}));
   });
   observe.observe(result,{childList:true});
   input.value='项目 999.md';
   input.dispatchEvent(new InputEvent('input',{bubbles:true}));
  });
 });
 assert.equal(timing.rows,find('项目 999.md').length);
 await quick.press('Escape');
 console.log('PASS: full 10,000-file index with measured ranked first paint',JSON.stringify({prepareMs,searchMs,...timing}));

 await page.evaluate(()=>window.mokune.receive({type:'workspace',token:'qa',name:'测试库',children:[{id:'guides',name:'guides',kind:'folder'}]}));
 await page.locator('[data-path="guides"]').click();
 const same=page.locator('[data-path="guides/25.md"]'),scroll=page.locator('.files-scroll');
 await same.focus();
 const before=await scroll.evaluate(node=>node.scrollTop);
 await same.evaluate(node=>window.__sameRow=node);
 await page.evaluate(()=>{
  window.__treeUpdate=true;
  window.mokune.receive({type:'workspace',token:'qa',name:'测试库',invalidate:true,children:[{id:'guides',name:'guides',kind:'folder'}]});
 });
 await page.locator('[data-path="guides/00.md"]').waitFor({state:'detached'});
 assert.equal(await same.evaluate(node=>node===window.__sameRow&&node===document.activeElement),true);
 assert.equal(await scroll.evaluate(node=>node.scrollTop),before);
 console.log('PASS: filesystem refresh retains unchanged rows, focus and scroll');

 const load=(raw,id)=>page.evaluate(({raw,id})=>window.mokune.receive({type:'load',raw,tabID:id,name:id+'.md',hasPath:true}),{raw,id});
 const dense='首行纯正文示例\n\n'+Array.from({length:1000},(_,i)=>`## 节 ${i}\n\n正文一段文字\n`).join('\n');
 await load(dense,'outline');
 await action('outline');
 const headings=page.locator('#outline .outline-heading');
 await headings.nth(999).waitFor();
 await headings.nth(999).evaluate(node=>window.__sameHeading=node);
 await page.evaluate(()=>window.mokune.receive({type:'action',action:'navigateLine',line:1,column:4}));
 await page.keyboard.insertText('改');
 await page.waitForTimeout(260);
 assert.equal(await headings.nth(999).evaluate(node=>node===window.__sameHeading),true);
 await headings.nth(999).click();
 const anchor=await page.evaluate(()=>window.mokune.snapshot().selection.ranges[0].anchor);
 assert.equal(anchor,dense.indexOf('## 节 999')+1);
 for(let step=0;step<4;step++)await page.keyboard.press('ArrowRight');
 await page.keyboard.insertText('改');
 await page.waitForFunction(()=>document.querySelector('#outline .outline-heading:last-child')?.textContent.includes('节改'));
 console.log('PASS: a plain body edit shifts 1,000 heading positions without rebuilding outline buttons');

 const large='# 可先阅读\n\n公式 $x^2$。\n\n'+('常用文稿 paragraph with multiple words and spaced layout.\n\n'.repeat(4000));
 const pending=await page.evaluate(raw=>{
  window.mokune.receive({type:'load',raw,tabID:'large',name:'大文稿.md'});
  return {status:!document.querySelector('#preview-progress').hidden,body:document.querySelector('.cm-content').textContent.includes('可先阅读'),
   preview:!!document.querySelector('.md-math-inline'),title:document.querySelector('#filename').textContent};
 },large);
 assert.deepEqual(pending,{status:true,body:true,preview:false,title:'大文稿.md'});
 await page.locator('.md-math-inline .katex').waitFor();
 assert.equal(await page.locator('#preview-progress').isVisible(),false);
 assert.equal(await page.evaluate(()=>window.mokune.snapshot().raw),large);
 console.log('PASS: document title and text precede rich preview and source is unchanged');

 await load('# 并行进度\n\n正文简单导出。','parallel');
 await action('exportHTML');
 await page.waitForFunction(()=>window.__messages.some(m=>m.command==='writeExport'));
 await page.keyboard.press('Meta+Shift+f');
 const modal=page.locator('#workspace-search'),notice=modal.locator('.workspace-search-export-progress');
 await notice.waitFor();
 await modal.getByRole('searchbox',{name:'全局查找内容'}).fill('并行');
 await page.waitForFunction(()=>window.__messages.some(m=>m.command==='searchWorkspace'&&m.query==='并行'));
 await page.evaluate(()=>{
  const job=window.__messages.findLast(m=>m.command==='writeExport');
  const query=window.__messages.findLast(m=>m.command==='searchWorkspace');
  window.mokune.receive({type:'exportProgress',exportID:job.exportID,message:'正在写入 PDF'});
  window.mokune.receive({type:'workspaceSearchProgress',clientID:query.clientID,token:'qa',phase:'indexing',scanned:100,total:300});
 });
 assert.match(await notice.textContent(),/正在写入 PDF/);
 assert.match(await modal.locator('.workspace-search-status').textContent(),/正在索引/);
 await notice.getByRole('button',{name:'取消导出'}).click();
 const cancelled=await page.evaluate(()=>{
  const cancel=window.__messages.findLast(m=>m.command==='cancelExport');
  window.mokune.receive({type:'exportFinished',exportID:cancel.exportID,cancelled:true});
  return !!cancel;
 });
 assert.equal(cancelled,true);
 assert.equal(await notice.isVisible(),false);
 assert.equal(await modal.isVisible(),true);
 assert.equal(await modal.locator('.workspace-search-results').getAttribute('aria-busy'),'true');
 await modal.locator('[data-close]').click();
 console.log('PASS: simultaneous search and export report independently and cancel individually');

 const cacheSize=()=>page.evaluate(()=>window.mokune.diagnostics().scientificCacheEntries);
 const baseline=await cacheSize(),cdp=await page.context().newCDPSession(page);
 const usedHeap=async()=>{
  await cdp.send('HeapProfiler.collectGarbage');
  return (await cdp.send('Runtime.getHeapUsage')).usedSize;
 };
 for(let i=0;i<6;i++){
  if(i<3){
   const edges=Array.from({length:18},(_,step)=>`N${i}_${step} --> N${i}_${step+1}`).join('\n');
   await load(['# 独立图表缓存','','```mermaid','graph LR',edges,'```',''].join('\n'),`cache-${i}`);
   await page.locator('[data-kind="mermaid"] svg').waitFor();
  }else{
   await load(`# 独立公式缓存 ${i}\n\n看这里 $q+${i}$\n`,`cache-${i}`);
   await page.locator('.md-math-inline .katex').waitFor();
  }
 }
 assert.equal(await cacheSize(),baseline+6);
 await load('# 检查后台缓存','final');
 const heapWithTabs=await usedHeap();
 for(let i=0;i<6;i++)await page.evaluate(id=>window.mokune.receive({type:'tabClosed',id}),`cache-${i}`);
 assert.equal(await cacheSize(),baseline);
 const heapAfterClose=await usedHeap();
 assert.deepEqual(errors,[]);
 await mkdir('output',{recursive:true});
 await writeFile('output/workspace-responsiveness.json',JSON.stringify({fileCount:files.length,prepareMs,searchMs,...timing,heapWithTabs,heapAfterClose,browser:browser.version()},null,2));
 console.log('PASS: closing background tabs purges their rendered resources only');
}finally{await browser.close();}
