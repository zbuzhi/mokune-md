import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createTestPage} from './browser-page.mjs';

const executablePath=process.env.CHROME_EXECUTABLE;
const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
try{
 const page=await createTestPage(browser,{viewport:{width:1320,height:900}});
 page.on('pageerror',error=>{throw error;});
 page.setDefaultTimeout(9500);
 await page.addInitScript(()=>{
  window.__messages=[];
  window.webkit={messageHandlers:{mokune:{postMessage:message=>{
   window.__messages.push(message);
   if(message.command==='copyDocumentText')queueMicrotask(()=>window.mokune.receive({type:'clipboardResult',id:message.id}));
  }}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');
 await page.waitForFunction(()=>window.mokune);
 const action=(action,extra={})=>page.evaluate(({action,extra})=>window.mokune.receive({type:'action',action,...extra}),{action,extra});
 const load=(raw,name)=>page.evaluate(({raw,name})=>window.mokune.receive({type:'load',raw,name,tabID:name,hasPath:true}),{raw,name});
 const snap=()=>page.evaluate(()=>window.mokune.snapshot());
 const outline=page.locator('#outline'),fold=page.locator('#outline-fold-section'),copy=page.locator('#outline-copy-section');
 const source='\ufeff# 章节\r\n\r\n第一节正文  \n\n## 子节\r\n\r\n子节正文\n\n# 章节\n\n第二节正文\r\n\r\n# 收尾\n';
 await load(source,'章节验证.md');
 await action('outline');
 await outline.getByRole('button',{name:'H1 章节',exact:true}).first().click();
 await fold.click();
 assert.equal(await fold.textContent(),'展开本节');
 assert.match(await outline.locator('.section-folded').getAttribute('aria-label'),/章节，正文已折叠/);
 assert.equal(await page.locator('.cm-foldPlaceholder').count(),1);
 assert.equal(await page.getByText('第一节正文',{exact:true}).isVisible(),false);
 assert.equal(await page.getByText('子节正文',{exact:true}).isVisible(),false);
 assert.equal(await page.getByText('第二节正文',{exact:true}).isVisible(),true);
 assert.equal((await snap()).raw,source);
 await action('navigateLine',{line:7,column:1});
 assert.equal(await page.locator('.cm-foldPlaceholder').count(),0);
 assert.equal(await page.getByText('子节正文',{exact:true}).isVisible(),true);
 await action('source');
 await action('navigateLine',{line:1,column:1});
 await page.evaluate(()=>window.mokune.receive({type:'shortcutCommand',commandID:'foldSection'}));
 assert.equal(await page.locator('.cm-foldPlaceholder').count(),1);
 await action('source');
 assert.equal(await page.locator('.cm-foldPlaceholder').count(),1);
 await action('navigateAnchor',{fragment:'子节'});
 assert.equal(await page.locator('.cm-foldPlaceholder').count(),0);
 assert.equal((await snap()).raw,source);
 console.log('PASS: section folds preserve source, mode and child navigation');

 await action('outline');
 await outline.getByRole('button',{name:'H1 章节',exact:true}).last().click();
 await copy.click();
 await page.waitForFunction(()=>window.__messages.some(m=>m.command==='copyDocumentText'));
 const link=await page.evaluate(()=>window.__messages.findLast(m=>m.command==='copyDocumentText').text);
 assert.equal(link,'[章节](#%E7%AB%A0%E8%8A%82-1)');
 await action('navigateAnchor',{fragment:link.match(/\((#[^)]+)/)[1]});
 const position=source.slice(1).replaceAll('\r\n','\n').lastIndexOf('# 章节');
 assert.equal((await snap()).selection.ranges[0].anchor,position);
 assert.equal((await snap()).raw,source);
 console.log('PASS: duplicate title copies a stable Markdown link to the same occurrence');

 const raw=[
  '# 原样保存工程笔记','','把流程记录下来，保留每项功能。','',
  '```mermaid','graph LR','A[输入] --> B[打印]','```','',
  '| GRID-ID | GRID-TEXT |','| --- | --- |',
  ...Array.from({length:60},(_,i)=>`| PRINT-ROW-${String(i).padStart(2,'0')} | 内容可检索，保持原样保存 |`),''
 ].join('\n');
 const name='打印样本 & 协作 PrintTest.md';
 await load(raw,name);
 await action('appearance');
 await page.locator('[data-theme=graphite]').click();
 await page.locator('#appearance-close').click();
 await page.keyboard.press('Meta+p');
 const panel=page.locator('#export-panel');
 await panel.getByRole('checkbox',{name:'浅色打印'}).check();
 await panel.getByRole('checkbox',{name:'标题与页码'}).check();
 const preview=panel.getByRole('img',{name:'页眉页脚预览'});
 assert.match(await preview.textContent(),/打印样本 & 协作 PrintTest.*1 \/ …/);
 await panel.getByRole('combobox',{name:'导出纸张'}).selectOption('letter');
 await panel.getByRole('combobox',{name:'导出方向'}).selectOption('landscape');
 await panel.getByRole('combobox',{name:'导出页边距'}).selectOption('10');
 assert.match(await panel.locator('[role=status]').textContent(),/US Letter 横向 · 边距 10 mm · 浅色打印 · 标题与页码/);

 async function finish(format){
  await page.waitForFunction(format=>window.__messages.some(m=>m.command==='writeExport'&&m.format===format),format);
  return page.evaluate(format=>{
   const job=window.__messages.findLast(m=>m.command==='writeExport'&&m.format===format);
   window.mokune.receive({type:'exportFinished',exportID:job.exportID,format});
   return job.html;
  },format);
 }
 await panel.getByRole('button',{name:'导出…'}).click();
 const native=await finish('pdf');
 assert.match(native,/<meta name="mokune-running-marks" content="on">/);
 assert.match(native,/<meta name="mokune-light-print" content="on">/);
 assert.match(native,/--background:#ffffff/);
 await action('exportHTML');
 const html=await finish('html');
 const exported=await createTestPage(browser);
 await exported.setContent(html);
 const background=()=>exported.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor);
 assert.notEqual(await background(),'rgb(255, 255, 255)');
 assert.equal(await exported.locator('.export-screen-diagram').isVisible(),true);
 assert.equal(await exported.locator('.export-print-diagram').isVisible(),false);
 await exported.emulateMedia({media:'print'});
 assert.equal(await background(),'rgb(255, 255, 255)');
 assert.equal(await exported.locator('.export-screen-diagram').isVisible(),false);
 assert.equal(await exported.locator('.export-print-diagram').isVisible(),true);
 assert.equal(await page.locator('body').evaluate(node=>node.classList.contains('dark')),true);
 assert.equal((await snap()).raw,raw);
 await mkdir('.build',{recursive:true});
 await writeFile('.build/print-running.html',native);
 await exported.pdf({path:'.build/print-browser.pdf',preferCSSPageSize:true,printBackground:true});
 console.log('PASS: light print, live layout preview and independent HTML/PDF rendering');
}finally{await browser.close();}
