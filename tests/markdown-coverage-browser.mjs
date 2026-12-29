import {createTestPage} from './browser-page.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
const checks=[],errors=[];
try{
 const page=await createTestPage(browser,{viewport:{width:1400,height:1200}});page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.__messages=[];window.webkit={messageHandlers:{mokune:{postMessage:m=>window.__messages.push(m)}}};localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));});
 await page.goto('http://127.0.0.1:4173/dist/web/');await page.waitForFunction(()=>window.mokune);
 const load=raw=>page.evaluate(raw=>window.mokune.receive({type:'load',raw,name:'Markdown 覆盖验收.md',hasPath:true}),raw),snapshot=()=>page.evaluate(()=>window.mokune.snapshot());
 const fixture='# 语法验收\n\n**加粗 `inline`**、***强调***、~~删除 `code`~~、``保留 ` 字符``。\n\n- 无序列表\n  + 嵌套项目\n1. 编号列表\n2. 第二项\n\n- [x] 完成\n- [ ] 待办\n\nSetext 标题\n---\n\nwww.example.com 和 https://example.com\n\n\\*字面星号\\*\n\n---\n\n> 引用\n> - **嵌套列表**\n\n- **询价单物料： **定时检测\n- **标准件：**根据物料分类\n';
 await load(fixture);await page.waitForTimeout(250);
 assert.equal(await page.locator('.md-strong .md-inline-code').first().textContent(),'inline');
 assert.ok(await page.locator('.md-strike .md-inline-code').count()>0);assert.ok((await page.locator('.md-emphasis').allTextContents()).some(s=>s.includes('强调')));checks.push('nested bold/emphasis/strike and single/double-backtick code render independently');
 assert.ok(await page.locator('.md-list-bullet').count()>=3);assert.equal(await page.locator('.md-task-checkbox').count(),2);assert.equal(await page.locator('.md-h2').filter({hasText:'Setext 标题'}).count(),1);assert.equal(await page.locator('.md-rich-hr').count(),1);checks.push('unordered/nested/ordered/task lists, Setext headings and rules render');
 assert.ok(await page.locator('[data-link-reference="http://www.example.com"]').count()>0);checks.push('GFM bare URL is visibly linked');
 for(const sourceMode of [false,true]){
  if(sourceMode)await page.evaluate(()=>window.mokune.receive({type:'action',action:'source'}));
  for(const label of ['询价单物料：','标准件：']){
   const weight=await page.locator('.cm-line').filter({hasText:label}).evaluate((line,text)=>{
    const walker=document.createTreeWalker(line,NodeFilter.SHOW_TEXT);
    while(walker.nextNode())if(walker.currentNode.textContent.includes(text))return Number(getComputedStyle(walker.currentNode.parentElement).fontWeight);
   },label);
   assert.ok(weight>=600,label+' has bold text in '+(sourceMode?'source':'preview'));
  }
 }
 await page.evaluate(()=>window.mokune.receive({type:'action',action:'source'}));
 checks.push('Chinese list labels with punctuation or inner spaces are bold in live and source modes');
 assert.equal((await snapshot()).raw,fixture);
 const languages=[['javascript','const answer = "hello"; // note','keyword'],['typescript','interface User { name: string }; const n: number = 42;','keyword'],['java','public class Main { String text = "hello"; }','keyword'],['python','def greet():\n    return "hello" # note','keyword'],['rust','fn main() { let value = 42; }','keyword'],['cpp','int main() { return 42; }','keyword'],['go','package main\nfunc main() { println("hi") }','keyword'],['sql','SELECT name FROM users WHERE id = 42;','keyword'],['json','{"name": "hello", "count": 42}','string'],['html','<div class="hello">text</div>','propertyName'],['css','.card { color: red; margin: 4px; }','propertyName'],['bash','#!/bin/bash\necho "hello"','string']];
 for(const [language,code,token]of languages){await load('# 代码\n\n```'+language+'\n'+code+'\n```');await page.locator('.md-code .tok-'+token).first().waitFor();const colors=await page.locator('.md-code [class*="tok-"]').evaluateAll(nodes=>[...new Set(nodes.map(n=>getComputedStyle(n).color))]);assert.ok(colors.length>=2,language+': distinct semantic colors');const pair=await page.evaluate(()=>{const keyword=document.querySelector('.md-code .tok-keyword'),string=document.querySelector('.md-code .tok-string');return keyword&&string?[getComputedStyle(keyword).color,getComputedStyle(string).color]:null;});if(pair)assert.notEqual(pair[0],pair[1],language+': keyword/string differ');assert.ok((await snapshot()).raw.includes('```'+language));}
 checks.push('12 code languages load correct syntax parsers and at least two semantic colors');
 await load('# 切换\n\n```\npublic class Main { String text = "hi"; }\n```');assert.equal(await page.locator('.md-code .tok-keyword').count(),0);
 await page.getByRole('button',{name:'选择代码语言'}).click();await page.locator('#utility-input').fill('Java');await page.locator('.utility-result').filter({has:page.getByText('Java',{exact:true})}).first().click();await page.locator('.md-code .tok-keyword').first().waitFor();assert.ok((await snapshot()).raw.includes('```java'));
 await page.evaluate(()=>window.mokune.receive({type:'action',action:'undo'}));assert.ok(!(await snapshot()).raw.includes('```java'));checks.push('language picker changes actual highlighting; one undo restores the fence');
 const raw='\ufeff'+fixture.replaceAll('\n','\r\n')+'尾随  \r';await load(raw);await page.waitForTimeout(150);assert.equal((await snapshot()).raw,raw);
 const docBefore=await snapshot();await page.evaluate(()=>{document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'nihao'}));});await page.evaluate(()=>window.mokune.receive({type:'action',action:'source'}));assert.equal((await snapshot()).sourceMode,docBefore.sourceMode);assert.equal((await snapshot()).raw,raw);await page.evaluate(()=>document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'你好'})));await page.waitForTimeout(100);assert.equal((await snapshot()).composing,false);checks.push('Chinese composition freezes reconfiguration and retains BOM/mixed EOL/trailing spaces');
 await page.evaluate(()=>window.mokune.receive({type:'action',action:'source'}));await page.evaluate(()=>window.mokune.receive({type:'action',action:'source'}));assert.equal((await snapshot()).raw,raw);checks.push('source/live round trip is lossless');
 await load(fixture);await page.evaluate(()=>{window.__messages=[];window.mokune.receive({type:'action',action:'exportHTML'});});await page.waitForFunction(()=>window.__messages.some(m=>m.command==='writeExport'));
 const html=await page.evaluate(()=>window.__messages.find(m=>m.command==='writeExport').html),output=await createTestPage(browser);await output.setContent(html);assert.equal(await output.locator('.task-marker[aria-checked="true"]').count(),1);assert.equal(await output.locator('.task-marker[aria-checked="false"]').count(),1);assert.equal(await output.locator('strong code').first().textContent(),'inline');assert.deepEqual(await output.locator('li strong').allTextContents(),['嵌套列表','询价单物料： ','标准件：']);assert.ok(await output.locator('h2').count()>0);assert.equal(await output.locator('script').count(),0);checks.push('export shares nested formatting, tasks, headings and inert HTML');await writeFile('output/html/mokune-markdown-coverage.html',html);
 await page.evaluate(()=>window.mokune.receive({type:'exportFinished',exportID:window.__messages.findLast(m=>m.command==='exportStatus')?.exportID,cancelled:true}));await load('# 高亮验收\n\n**加粗 `inline`** 和 ``多重 ` 标记``\n\n- 无序列表\n  - 子项\n\n```java\npublic class Main {\n  String text = "hello"; // comment\n}\n```\n\n```python\ndef greet():\n    return 42\n```');await page.waitForTimeout(250);await mkdir('output',{recursive:true});await page.screenshot({path:'output/markdown-coverage.png'});
 assert.deepEqual(errors,[]);await writeFile('output/markdown-coverage-browser.json',JSON.stringify({checks,errors},null,2));console.log(`Markdown coverage browser checks passed: ${checks.length}`);
}finally{await browser.close();}
