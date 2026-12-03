import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';
import {chromium} from 'playwright';
import {createTestPage} from './browser-page.mjs';

const executablePath=process.env.CHROME_EXECUTABLE;
const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
const output='output/regression-baseline',size={width:1180,height:800};
const directory='工程札记',filename='编辑器维护.md';
const editorSource='# 编辑器维护\n\n统一记录版本、检索和导出的验收。\n\n## 当前章节\n\n保持中文和英文 Markdown 原文，检查关键流程。\n\n| 操作 | 验收 |\n| --- | --- |\n| 查找 | 跳到匹配内容 |\n| 导出 | 预览版式 |\n\n## 下一步\n\n继续记录使用体验。\n';
const segment='## 记录\n\n中文 Markdown baseline builds a consistent measurement for document navigation.\n\n';
const documentOfSize=bytes=>'# 响应测试\n\n'+segment.repeat(Math.ceil(bytes/Buffer.byteLength(segment)));
const large=documentOfSize(300000),printSource=documentOfSize(80000);
const files=Array.from({length:10000},(_,i)=>({name:`工作记录 ${i}.md`,path:`记录 ${i%100}/工作记录 ${i}.md`}));
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
await mkdir(output,{recursive:true});

try{
 const page=await createTestPage(browser,{viewport:size,reducedMotion:'reduce',colorScheme:'light'});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(({directory,filename})=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false,rememberPosition:false}));
  window.__records=[];
  window.webkit={messageHandlers:{mokune:{postMessage:message=>{
   window.__records.push(message);
   if(message.command==='queryWorkspaceFiles'){
    window.mokune.receive({type:'workspaceFiles',id:message.id,token:'fixed',items:window.__files});
   }
   if(message.command==='searchWorkspace'){
    window.mokune.receive({type:'workspaceSearchResults',id:message.id,token:'fixed',found:2,items:[
     {path:filename,name:filename,line:3,column:1,snippet:'统一记录版本、检索和导出的验收。',matchStart:14,matchLength:2},
     {path:'导出约定.md',name:'导出约定.md',line:5,column:3,snippet:'编写导出时检查打印标题、页码与留白。',matchStart:2,matchLength:2}
    ]});
   }
  }}}};
 },{directory,filename});
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 await page.evaluate(files=>window.__files=files,files);
 const receive=value=>page.evaluate(value=>window.mokune.receive(value),value);
 const action=action=>receive({type:'action',action});
 async function fixture(){
  await receive({type:'load',raw:editorSource,tabID:'fixture',name:filename,folder:directory,hasPath:true,replace:true,
   documentKey:'/fixture/'+filename});
  await receive({type:'tabs',active:'fixture',items:[
   {id:'fixture',name:filename,path:'/fixture/'+filename,pinned:true},
   {id:'output',name:'导出约定.md',path:'/fixture/导出约定.md'}]});
  await receive({type:'workspace',token:'fixed',name:directory,currentPath:filename,children:[
   {id:filename,name:filename,kind:'file'},{id:'导出约定.md',name:'导出约定.md',kind:'file'},
   {id:'归档',name:'归档',kind:'folder'}
  ]});
 }
 await fixture();
 const gallery=[];
 for(const theme of ['paper','graphite']){
  await action('appearance');await page.locator(`[data-theme="${theme}"]`).click();await page.locator('#appearance-close').click();
  await action('outline');
  await page.locator('#outline-panel').waitFor();
  await page.screenshot({path:`${output}/editor-${theme}.png`,animations:'disabled',caret:'hide'});
  await page.locator('#outline-close').click();
  await action('workspaceSearch');
  const searchInput=page.locator('#workspace-search-input');
  await searchInput.fill('导出');
  await page.locator('.workspace-search-result').last().waitFor();
  await page.screenshot({path:`${output}/search-${theme}.png`,animations:'disabled',caret:'hide'});
  await searchInput.press('Escape');
  await action('export');
  await page.getByRole('checkbox',{name:'标题与页码'}).check();
  await page.screenshot({path:`${output}/print-${theme}.png`,animations:'disabled',caret:'hide'});
  await page.locator('#export-panel [data-close]').click();
  gallery.push(theme);
 }
 assert.equal(gallery.length,2);

 const cdp=await page.context().newCDPSession(page);
 const timings=await page.evaluate(async({large,printSource})=>{
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const action=action=>window.mokune.receive({type:'action',action});
  const load=(raw,name)=>window.mokune.receive({type:'load',raw,tabID:'performance',replace:true,name});
  const loadMs=[];
  for(let i=0;i<5;i++){
   const start=performance.now();
   load(large,'大文稿.md');await frame();
   if(document.querySelector('#filename').textContent!=='大文稿.md')throw new Error('Large document did not reach first frame');
   loadMs.push(performance.now()-start);
  }
  await new Promise(resolve=>setTimeout(resolve,540));
  const scroller=document.querySelector('.cm-scroller'),scrollStart=performance.now();
  for(const fraction of [.25,.5,.9,0]){
   scroller.scrollTop=(scroller.scrollHeight-scroller.clientHeight)*fraction;
   await frame();
  }
  const scrollMs=performance.now()-scrollStart;
  action('quickOpen');
  const input=document.querySelector('#utility-input'),results=document.querySelector('#utility-results');
  const waitForRows=(check,run=()=>{})=>new Promise((resolve,reject)=>{
   let timeout;
   const done=()=>{if(!check())return;observer.disconnect();clearTimeout(timeout);resolve();};
   const observer=new MutationObserver(done);
   observer.observe(results,{childList:true,subtree:true});
   timeout=setTimeout(()=>{observer.disconnect();reject(new Error('Quick Open did not render expected rows'));},10000);
   run();done();
  });
  await waitForRows(()=>results.children.length===50);
  const start=performance.now();
  await waitForRows(()=>results.querySelector('strong')?.textContent==='工作记录 4321.md',()=>{
   input.value='工作记录 4321.md';
   input.dispatchEvent(new InputEvent('input',{bubbles:true}));
  });
  const searchMs=performance.now()-start;
  document.querySelector('#utility-close').click();
  load(printSource,'导出基线.md');
  window.__records=[];
  const exportStart=performance.now();
  action('exportHTML');
  const write=await new Promise((resolve,reject)=>{
   const end=performance.now()+20000;
   const inspect=()=>{
    const job=window.__records.find(message=>message.command==='writeExport');
    if(job)resolve(job);
    else if(performance.now()>end)reject(new Error('HTML export did not finish'));
    else setTimeout(inspect,5);
   };
   inspect();
  });
  const exportMs=performance.now()-exportStart;
  window.mokune.receive({type:'exportFinished',exportID:write.exportID,format:'html'});
  window.__records=[];
  load('# 释放预览\n','清理.md');
  await frame();
  return {loadMs,scrollMs,searchMs,exportMs};
 },{large,printSource});
 await cdp.send('HeapProfiler.collectGarbage');
 const heapBytes=(await cdp.send('Runtime.getHeapUsage')).usedSize;
 const report={
  fixture:'mokune-regression-v1',
  environment:{browser:browser.version(),os:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model},
  size,
  workload:{files:files.length,loadBytes:Buffer.byteLength(large),exportBytes:Buffer.byteLength(printSource)},
  metrics:{loadMs:median(timings.loadMs),searchMs:timings.searchMs,scrollMs:timings.scrollMs,exportMs:timings.exportMs,heapBytes},
  loadSamplesMs:timings.loadMs,
  screenshots:gallery.flatMap(theme=>['editor','search','print'].map(view=>`${view}-${theme}.png`))
 };
 assert.deepEqual(errors,[]);
 const referenceIndex=process.argv.indexOf('--compare');
 let comparable=true;
 if(referenceIndex!==-1){
  const reference=JSON.parse(await readFile(process.argv[referenceIndex+1],'utf8'));
  comparable=reference.fixture===report.fixture &&
   ['browser','os','arch','cpu'].every(key=>reference.environment[key]===report.environment[key]);
  const floors={loadMs:35,searchMs:30,scrollMs:45,exportMs:90,heapBytes:2*1024*1024};
  report.regressions=comparable?Object.entries(report.metrics).flatMap(([metric,value])=>{
   const previous=reference.metrics[metric];
   if(!Number.isFinite(previous))throw new Error('Reference lacks '+metric);
   const limit=previous+Math.max(previous*.35,floors[metric]);
   return value>limit?[{metric,previous,value,limit}]:[];
  }):null;
 }
 await writeFile(output+'/results.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report.metrics));
 if(!comparable)console.log('Reference environment differs. Timings were captured without comparing.');
 if(report.regressions?.length){console.error('Regressions detected:',report.regressions);process.exitCode=1;}
}finally{await browser.close();}
