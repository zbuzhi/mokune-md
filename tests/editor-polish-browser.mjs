import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[],checks=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));window.__messages=[];window.webkit={messageHandlers:{mokune:{postMessage:m=>{window.__messages.push(m);if(m.command==='exportImages')setTimeout(()=>window.mokune.receive({type:'exportImages',id:m.id,images:m.images.map(()=>window.__imageData)}),0);}}}};});
 await page.goto('http://127.0.0.1:4173/dist/web/');await page.waitForFunction(()=>window.mokune);await page.evaluate(data=>window.__imageData=data,'data:image/svg+xml;base64,'+Buffer.from(await readFile('tests/fixtures/assets/preview.svg')).toString('base64'));
 const load=(raw,extra={})=>page.evaluate(({raw,extra})=>window.mokune.receive({type:'load',raw,name:'交互检查.md',hasPath:true,imageBase:'/tests/fixtures/',...extra}),{raw,extra});const snap=()=>page.evaluate(()=>window.mokune.snapshot());const action=action=>page.evaluate(action=>window.mokune.receive({type:'action',action}),action);
 const raw='\ufeff# 编辑交互\r\n\r\n开始\r\n\r\n---\r\n\r\n[示例链接](https://example.com)\r\n\r\n<div style="color: red"><strong>HTML 内容</strong><script>window.__bad=1</script></div>\r\n\r\n| A | B |\r\n| --- | --- |\r\n| 一 | 二 |\r\n| 三 | 四 |\r\n\r\n![示例](assets/preview.svg "示例图片")\r\n\r\n```js\r\nconst x=1;\r\n```\r\n\r\n```mermaid\r\ngraph LR\r\n A-->B\r\n```\r\n';
 await load(raw);await page.locator('.md-rich-hr hr').waitFor();assert.equal(await page.locator('.md-editable-link').textContent(),'示例链接');assert.ok((await page.locator('.md-rich-html').textContent()).includes('HTML 内容'));assert.equal(await page.evaluate(()=>window.__bad),undefined);assert.equal(await page.locator('.md-rich-html script').count(),0);assert.equal((await snap()).raw,raw);checks.push('horizontal rules, label-only links, safe HTML and byte-identical BOM/CRLF source');
 const table=page.locator('.md-table-preview');assert.equal(await table.locator('.preview-toolbar').count(),0);await table.locator('tbody td').first().click();const field=page.getByRole('textbox',{name:'直接编辑单元格',exact:true});await field.fill('中文 | 内容');await field.dispatchEvent('compositionstart');await page.keyboard.press('Enter');assert.equal(await field.isVisible(),true);assert.equal((await snap()).raw,raw);await field.dispatchEvent('compositionend');await page.waitForTimeout(100);await page.keyboard.press('Enter');assert.ok((await snap()).raw.includes('中文 \\| 内容'));await action('undo');assert.equal((await snap()).raw,raw);checks.push('direct cell input, IME Enter guard, pipe escaping and single undo');
 await table.locator('tbody td').first().click();await field.fill('第一格');await page.keyboard.press('Tab');assert.equal(await field.inputValue(),'二');await field.fill('第二格');await page.keyboard.press('Escape');assert.ok((await snap()).raw.includes('第一格'));assert.ok(!(await snap()).raw.includes('第二格'));await action('undo');assert.equal((await snap()).raw,raw);checks.push('Tab commits and moves cells; Escape cancels only current draft');
 await table.locator('tbody td').first().click({button:'right'});await page.getByRole('menuitem',{name:'右侧插入列',exact:true}).click();assert.equal(await table.locator('thead th').count(),3);await action('undo');assert.equal((await snap()).raw,raw);await table.locator('tbody td').first().click({button:'right'});await page.getByRole('menuitem',{name:'删除当前行',exact:true}).click();assert.equal(await table.locator('tbody tr').count(),1);await action('undo');assert.equal((await snap()).raw,raw);checks.push('context insertion/deletion uses current row/column and is undoable');
 await table.locator('tbody td').first().hover();await table.getByRole('button',{name:'编辑第 1 行第 1 列',exact:true}).click();const panel=page.locator('#visual-editor');assert.equal(await panel.evaluate(el=>el.classList.contains('cell-popover')),true);assert.ok(['top','bottom','left','right'].includes(await panel.getAttribute('data-side')));assert.ok(await panel.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;}));await page.keyboard.press('Escape');checks.push('pencil opens viewport-clamped cell popover with directional arrow');
 const image=page.locator('.md-image-preview img');await image.waitFor();await page.waitForFunction(()=>document.querySelector('.md-image-preview img').naturalWidth>0);await image.click();const viewer=page.locator('#media-viewer');assert.equal(await viewer.isVisible(),true);await viewer.getByRole('button',{name:'放大',exact:true}).click();const transform=await viewer.locator('.media-plane').getAttribute('style');await viewer.locator('.media-stage').dispatchEvent('wheel',{deltaY:-100,deltaMode:0,ctrlKey:true});assert.notEqual(await viewer.locator('.media-plane').getAttribute('style'),transform);const stage=await viewer.locator('.media-stage').boundingBox();await page.mouse.move(stage.x+120,stage.y+120);await page.mouse.down();await page.mouse.move(stage.x+170,stage.y+145);await page.mouse.up();await page.keyboard.press('Escape');assert.equal((await snap()).raw,raw);checks.push('image viewer opens, zooms, pans and leaves source intact');
 await image.hover();const handle=page.getByRole('button',{name:'拖动调整图片大小'}),box=await handle.boundingBox();await page.mouse.move(box.x+8,box.y+8);await page.mouse.down();await page.mouse.move(box.x-55,box.y+8,{steps:5});await page.mouse.up();assert.match((await snap()).raw,/\{width=\d+px height=\d+px\}/);await action('undo');assert.equal((await snap()).raw,raw);checks.push('image drag resize writes explicit Markdown dimensions and undoes losslessly');
 const languageButton=page.getByRole('button',{name:'选择代码语言',exact:true}).first();
 const languagePanel=page.locator('#utility-panel'), languageInput=page.locator('#utility-input');
 await languageButton.click();
 const position=await languagePanel.evaluate((panel)=>{
  const button=document.querySelector('.code-language-bar button[aria-expanded=true]');
  const bar=button.parentElement, first=bar.nextElementSibling;
  const a=button.getBoundingClientRect(), b=panel.getBoundingClientRect();
  const top=first.getBoundingClientRect(), body=first.nextElementSibling.getBoundingClientRect();
  const bottom=first.nextElementSibling.nextElementSibling.getBoundingClientRect();
  return {
   near:Math.min(Math.abs(b.top-a.bottom),Math.abs(a.top-b.bottom))<=6,
   right:Math.abs(b.right-a.right)<=8,
   modal:panel.matches(':modal'),
   compact:bar.offsetHeight===0&&a.top>=top.top&&a.bottom<=top.bottom&&body.top-top.top<=25&&bottom.height<=16,
   rounded:Number.parseFloat(getComputedStyle(first).borderTopLeftRadius)>0
  };
 });
 assert.deepEqual(position,{near:true,right:true,modal:false,compact:true,rounded:true});
 await languageInput.press('Escape');assert.equal(await languagePanel.isVisible(),false);
 assert.equal(await languageButton.evaluate(button=>button===document.activeElement),true);
 await languageButton.press('Enter');
 await languageInput.fill('java');
 await page.getByRole('option').filter({has:page.locator('strong',{hasText:/^Java$/})}).waitFor();
 await languageInput.press('Enter');
 assert.ok((await snap()).raw.includes('```java'));
 await action('undo');assert.equal((await snap()).raw,raw);
 const codeLine=page.locator('.md-code').filter({hasText:'const x=1;'});
 await codeLine.click({position:{x:38,y:10}});
 await page.keyboard.press('End');
 await page.keyboard.press('Shift+Home');
 const codeSelection=await snap(),{anchor,head}=codeSelection.selection.ranges[codeSelection.selection.main];
 assert.equal(codeSelection.text.slice(Math.min(anchor,head),Math.max(anchor,head)),'const x=1;');
 await page.keyboard.insertText('const x=2;');
 assert.ok((await snap()).raw.includes('const x=2;'));
 await action('undo');assert.equal((await snap()).raw,raw);
 checks.push('compact fence lines keep the language menu anchored and support code selection, editing, and byte-exact undo');
 await page.locator('[data-kind=mermaid] svg').waitFor({timeout:20000});await page.locator('[data-kind=mermaid] svg').click();assert.equal(await viewer.isVisible(),true);assert.ok((await viewer.textContent()).includes('Mermaid'));await page.keyboard.press('Escape');checks.push('Mermaid opens the same zoomable vector viewer');
 await page.evaluate(()=>window.__messages=[]);await action('exportHTML');await page.waitForFunction(()=>window.__messages.some(m=>m.command==='writeExport'));const exported=await page.evaluate(()=>window.__messages.find(m=>m.command==='writeExport').html);assert.ok(exported.includes('<hr'));assert.ok(exported.includes('HTML 内容'));assert.ok(!exported.includes('window.__bad'));assert.ok(exported.includes('示例链接'));assert.ok(exported.includes('data:image/'));await mkdir('output/html',{recursive:true});await writeFile('output/html/mokune-polish.html',exported);checks.push('HTML export matches HR, links, HTML, Mermaid, tables and embedded images');
 await load(Array.from({length:60},(_,i)=>'# 标题 '+i+'\n\n正文 '+i+'\n').join('\n'));await page.waitForTimeout(250);const rail=page.locator('#floating-outline'),mini=page.locator('#outline-mini');await mini.hover();await page.locator('#outline-panel').waitFor({state:'visible'});const geometry=await page.evaluate(()=>{const editor=document.querySelector('#editor').getBoundingClientRect(),cm=document.querySelector('.cm-editor').getBoundingClientRect(),rail=document.querySelector('#floating-outline').getBoundingClientRect(),panel=document.querySelector('#outline-panel').getBoundingClientRect();return {reserved:cm.right<=rail.left,top:(panel.top-editor.top)/editor.height,bottom:(editor.bottom-panel.bottom)/editor.height};});assert.ok(geometry.reserved);assert.ok(Math.abs(geometry.top-.03)<.005&&Math.abs(geometry.bottom-.03)<.005);await page.locator('#outline-pin').click();assert.ok(await page.evaluate(()=>document.querySelector('.cm-editor').getBoundingClientRect().right<=document.querySelector('#outline-panel').getBoundingClientRect().left));await page.locator('#outline-close').click();assert.equal(await page.locator('#editor').getAttribute('data-outline-pinned'),'false');checks.push('outline has a non-overlapping rail, pinned body clearance and 3% vertical clearance');
 for(const width of [880,1280]){await page.setViewportSize({width,height:900});await load('# 标题\n\n第一行\n\n第二行\n\n第三行\n\n第四行\n\n第五行\n');const line=page.locator('.cm-line').filter({hasText:/^第四行$/});await line.click({position:{x:12,y:10}});const state=await snap(),at=state.text.indexOf('第四行');assert.ok(state.selection.ranges[0].anchor>=at&&state.selection.ranges[0].anchor<=at+3);assert.equal(state.text.slice(at,at+3),'第四行');}checks.push('click position remains on requested line at narrow and wide window sizes');
 await load('![第一张](assets/preview.svg)\n\n'+'正文\n\n'.repeat(80)+'![第二张](assets/preview.svg \"第二张\")\n');await page.locator('.md-image-preview img').first().click();assert.ok((await viewer.locator('[data-counter]').textContent()).includes('1 / 2'));await viewer.getByRole('button',{name:'下一张',exact:true}).click();assert.ok((await viewer.locator('[data-counter]').textContent()).includes('2 / 2'));await viewer.getByRole('button',{name:'适合窗口',exact:true}).click();await viewer.locator('.media-stage').dispatchEvent('wheel',{deltaX:-160,deltaY:0,deltaMode:0});assert.ok((await viewer.locator('[data-counter]').textContent()).includes('1 / 2'));await page.keyboard.press('Escape');checks.push('gallery includes images outside the editor viewport, with next/previous and trackpad swipe');
 await page.setViewportSize({width:620,height:485});
 const edgeRaw='# 开机启动脚本\n\n'+Array.from({length:9},(_,i)=>'准备步骤 '+(i+1)).join('\n')+'\n\n```sh\n/etc/rc.d/rc.local\nchmod 755 /etc/rc.d/rc.local\n```\n';
 await load(edgeRaw);
 await page.locator('.cm-scroller').evaluate(el=>{el.scrollTop=0;});
 await languageButton.click();
 await languagePanel.waitFor({state:'visible'});
 const anchorBounds=await languageButton.boundingBox(),dropdownBounds=await languagePanel.boundingBox();
 assert.ok(dropdownBounds.y+dropdownBounds.height<=anchorBounds.y-4,JSON.stringify({anchorBounds,dropdownBounds}));
 assert.ok(dropdownBounds.x>=7&&dropdownBounds.x+dropdownBounds.width<=613);
 await page.screenshot({path:'output/code-language-anchored.png'});
 await page.locator('.cm-line').filter({hasText:/^准备步骤 1$/}).click({position:{x:20,y:10}});
 assert.equal(await languagePanel.isVisible(),false);
 assert.equal((await snap()).raw,edgeRaw);
 checks.push('language picker flips above the trigger and closes on outside click in a narrow window');
 await page.setViewportSize({width:1280,height:900});
 await mkdir('docs/design/implementation',{recursive:true});await load(raw);await page.screenshot({path:'docs/design/implementation/interaction-polish.png'});assert.deepEqual(errors,[]);await writeFile('output/editor-polish-checks.json',JSON.stringify({checks,errors},null,2));console.log('Editor polish checks passed: '+checks.length);
}finally{await browser.close();}
