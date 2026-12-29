import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
import {createTestPage} from './browser-page.mjs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
const checks=[],errors=[];
try{
 const page=await createTestPage(browser,{viewport:{width:510,height:1800}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false,softWrap:true,fontSize:17}));
  window.webkit={messageHandlers:{mokune:{postMessage(){}}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const send=payload=>page.evaluate(m=>window.mokune.receive(m),payload);
 const action=(action,extra={})=>send({type:'action',action,...extra});
 const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const snapshot=()=>page.evaluate(()=>window.mokune.snapshot());
 const jump=async(line,column=1)=>{await action('navigateLine',{line,column});await settle();};
 const load=async raw=>{
  await send({type:'load',tabID:'layout',name:'排版.md',hasPath:true,replace:true,raw});
  await settle();
 };
 const lines=[
  '# 标题','','**正文**需要突出重点。','',
  '10. 有序列表内容较长时会自动换行，第二排文字要与第一排内容左侧对齐。请检查每份文档的编号和日期。',
  '    - [ ] **核对**外包装和物料编号，记录每个零件对应的交付时间和实际收到的数量。如有差异，在备注中说明。',
  '    - [x] 复核清单中的内容，包括物料编号和交付日期，完成后将相关资料放入归档文件夹。','',
  '> 引用第一段的说明比较长，第二行需要和第一行对齐，便于在较窄的阅读区域连续阅读。',
  '>',
  '> - 引用中的列表也应该保留对齐，编号前的空白和引用符号不应该被计入换行后的文字宽度。','',
  '正文之后有两个空行。','','','保留两行。','','~~~js','let a = 1;','','let b = 2;','~~~','','收尾'
 ];
 const raw='\ufeff'+lines.join('\r\n');
 await load(raw);
 const lineWith=text=>page.locator('.cm-line').filter({hasText:text}).first();
 const positions=async text=>lineWith(text).evaluate((line,word)=>{
  const walker=document.createTreeWalker(line,NodeFilter.SHOW_TEXT),r=document.createRange();
  let node;while((node=walker.nextNode())&&!node.textContent.includes(word)){}
  if(!node)throw Error('missing text '+word);
  r.setStart(node,node.textContent.indexOf(word));r.setEnd(line,line.childNodes.length);
  const box=line.getBoundingClientRect(),rows=[];
  for(const rect of r.getClientRects()){
   if(!rect.width||rows.length&&rect.top-box.top-rows.at(-1).y<14)continue;
   rows.push({x:rect.left-box.left,y:rect.top-box.top});
  }
  return rows;
 },text);
 const aligned=async word=>{
  const rows=await positions(word);
  assert.ok(rows.length>1,word+' wraps');
  for(const row of rows)assert.ok(Math.abs(row.x-rows[0].x)<1.5,word+' '+JSON.stringify(rows));
  return rows;
 };
 const height=el=>el.evaluate(e=>e.getBoundingClientRect().height);
 const bodyHeight=await height(lineWith('需要突出'));
 assert.ok(await height(page.locator('.md-paragraph-gap').first())<bodyHeight*.8);
 assert.equal(await page.locator('.md-code.md-paragraph-gap').count(),0);
 assert.equal(await lineWith('正文之后').evaluate(l=>[l.nextElementSibling,l.nextElementSibling.nextElementSibling].every(n=>!n.classList.contains('md-paragraph-gap'))),true);
 assert.ok(Math.abs((await positions('正文'))[0].x)<1.5);
 checks.push('compact paragraph separators preserve code and intentional empty lines, with flush bold labels');
 await aligned('有序列表');await aligned('复核清单');
 const task=await aligned('核对');
 assert.equal(await page.locator('.md-task-checkbox').count(),2);
 await jump(6,16);
 const active=await aligned('核对');
 assert.equal(active.length,task.length);
 assert.ok(Math.abs(active[0].x-task[0].x)<1);
 await page.keyboard.press('ArrowDown');await settle();
 const moved=(await snapshot()).selection.ranges[0].head;
 assert.ok(moved>lines.slice(0,5).join('\n').length+16&&moved<lines.slice(0,6).join('\n').length);
 await page.keyboard.press('Shift+Meta+ArrowLeft');
 const selected=(await snapshot()).selection.ranges[0];
 assert.equal(selected.anchor,moved);assert.ok(selected.head<moved&&selected.head>lines.slice(0,5).join('\n').length+5);
 checks.push('nested tasks retain wrap position in source and preview, plus visual-row navigation and selection');
 await jump(1);
 await aligned('引用第一段');await aligned('引用中的列表');
 const quote=await page.locator('.md-quote').evaluateAll(blocks=>blocks.map(n=>[n.getBoundingClientRect().top,n.getBoundingClientRect().bottom]));
 assert.equal(quote.length,3);
 for(let i=1;i<quote.length;i++)assert.ok(Math.abs(quote[i-1][1]-quote[i][0])<1);
 checks.push('blockquote rail and nested list remain continuous');
 await page.locator('.md-task-checkbox').first().click();
 assert.equal((await snapshot()).raw,raw.replace('[ ]','[x]'));
 await action('undo');assert.equal((await snapshot()).raw,raw);
 await action('source');await settle();
 assert.equal(await page.locator('.md-list-item,.md-paragraph-gap,.md-task-checkbox').count(),0);
 assert.equal((await snapshot()).raw,raw);
 await action('source');
 checks.push('interactive task, undo, BOM, CRLF and unstyled source mode');
 const table=['# 字段','','| 参数名称 | 类型 | 字节 | 必填 | 来源 | 场景 | 状态 | 备注 |',
  '| --- | --- | ---: | :---: | --- | --- | --- | --- |',
  '| \x60PRODUCT_MANAGER\x60 | String | 12 | 是 | 系统 | 仓库 | 启用 | 编号来自生产线 |',
  '| \x60DATE\x60 | Time | 5 | 否 | 手写 | 打印 | 启用 | 日期 |','','正文'].join('\n');
 await load(table);
 for(const width of [460,560,810,1250]){
  await page.setViewportSize({width,height:1100});await settle();
  const layout=await page.locator('.md-table-preview').evaluate(root=>{
   const table=root.querySelector('table'),r=document.createRange();
   function oneLine(el){r.selectNodeContents(el.querySelector('.cell-display'));return r.getBoundingClientRect().height<parseFloat(getComputedStyle(el).lineHeight)+1;}
   return [table.offsetWidth<=root.clientWidth+1,[...table.rows[0].cells].slice(1).every(oneLine),
    oneLine(table.rows[1].cells[1]),table.querySelector('code').textContent,getComputedStyle(table.rows[1].cells[2]).textAlign];
  });
  assert.deepEqual(layout,[true,true,true,'PRODUCT_MANAGER','right'],'table at '+width);
 }
 assert.equal((await snapshot()).raw,table);
 checks.push('eight columns fit without horizontal scrolling, preserving identifiers, alignments and short words');
 await page.setViewportSize({width:460,height:1100});await settle();
 const preview=page.locator('.md-table-preview');
 const wideFont=await preview.evaluate(root=>{
  const table=root.querySelector('table'),range=document.createRange();
  table.style.fontFamily='monospace';
  range.selectNodeContents(table.rows[1].cells[1].querySelector('.cell-display'));
  return [range.getClientRects().length,table.offsetWidth<=root.clientWidth+1];
 });
 assert.deepEqual(wideFont,[1,true],'a wider font can use spare space without breaking String');
 const dense=table.replace('String | 12 | 是 | 系统 | 仓库 | 启用 | 编号来自生产线',
  'String | 1200 | True | User | Import | Active | Notes').replace('\x60DATE\x60','Date');
 await load(dense);
 assert.ok(await preview.evaluate(root=>root.querySelector('table').offsetWidth<=root.clientWidth+1),
  'space reserved for short words cannot exceed the writing column');
 assert.equal((await snapshot()).raw,dense);
 checks.push('wide fonts and competing short fields share the available width');
 assert.deepEqual(errors,[]);
 await writeFile('output/writing-layout-browser.json',JSON.stringify({checks,errors},null,2));
 console.log('Writing layout checks passed: '+checks.length);
}finally{await browser.close();}
