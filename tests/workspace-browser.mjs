import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
try {
 const page=await browser.newPage({viewport:{width:1440,height:980}}),errors=[],checks=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.__commands=[];window.__dirs={'':[{id:'notes',name:'notes',kind:'folder'},{id:'archive',name:'archive',kind:'folder'},{id:'draft.md',name:'draft.md',kind:'file'}],notes:[],archive:[]};window.__current='draft.md';
  window.__refresh=()=>window.mokune.receive({type:'workspace',token:'workspace',name:'Mokune Notes',currentPath:window.__current,children:window.__dirs[''],invalidate:true});
  const emit=p=>window.mokune.receive(p),parent=p=>p.split('/').slice(0,-1).join('/');
  window.webkit={messageHandlers:{mokune:{postMessage:m=>{window.__commands.push(m);setTimeout(()=>{
   if(m.command==='readDirectory')emit({type:'directoryChildren',id:m.id,path:m.path,children:window.__dirs[m.path]||[]});
   if(m.command==='copyWorkspacePath')emit({type:'clipboardResult',id:m.id});
   if(m.command==='closeFolder'&&m.workspaceToken==='workspace')emit({type:'workspace',token:null});
   if(m.command==='workspaceMutation'){
    if(m.name==='duplicate.md'){emit({type:'workspaceMutationResult',id:m.id,error:'同名项目已存在，请换一个名字。'});return;}
    const operation=m.operation,oldPath=m.path||'',path=m.operation.startsWith('create')?[m.parent,m.name].filter(Boolean).join('/'):[operation==='rename'?parent(oldPath):m.parent,operation==='rename'?m.name:oldPath.split('/').at(-1)].filter(Boolean).join('/'),folder=operation==='createFolder';
    if(operation.startsWith('create')){(window.__dirs[m.parent]||=[]).push({id:path,name:m.name,kind:folder?'folder':'file'});if(folder)window.__dirs[path]=[];}
    else {
     const list=window.__dirs[parent(oldPath)],node=list.find(x=>x.id===oldPath);
     list.splice(list.indexOf(node),1);(window.__dirs[parent(path)]||=[]).push({...node,id:path,name:path.split('/').at(-1)});
     const remap=value=>value===oldPath||value.startsWith(oldPath+'/')?path+value.slice(oldPath.length):value;
     if(node.kind==='folder')window.__dirs=Object.fromEntries(Object.entries(window.__dirs).map(([dir,children])=>[remap(dir),children.map(child=>({...child,id:remap(child.id)}))]));
     const current=remap(window.__current);
     if(current!==window.__current){window.__current=current;emit({type:'relocated',name:current.split('/').at(-1),folder:parent(current),imageBase:''});}
    }
    emit({type:'workspaceMutationResult',id:m.id,operation,oldPath,path,parent:parent(path)});window.__refresh();
   }
  },25);}}}};
 });
 await page.goto('http://127.0.0.1:4173/dist/web/');await page.waitForFunction(()=>window.mokune);
 const raw='\ufeff# 流动的页边\r\n\r\n## 今天的安排\n\n保留原文  \r\n\n### 细节\n\n## 明天\n';
 await page.evaluate(raw=>{window.mokune.receive({type:'load',raw,name:'draft.md',hasPath:true});window.__refresh();},raw);
 const locator=path=>page.locator('.tree-item[data-path="'+path+'"]');
 await locator('draft.md').waitFor();
 await locator('').focus();
 await page.keyboard.press('n');
 assert.equal(await locator('notes').evaluate(row=>row===document.activeElement),true);
 await locator('archive').focus();
 await page.keyboard.press('ArrowRight');
 await locator('archive').locator('..').getByText('空文件夹',{exact:true}).waitFor();
 await page.keyboard.press('ArrowRight');
 assert.equal(await locator('archive').evaluate(row=>row===document.activeElement),true);
 await page.keyboard.press('Shift+F10');
 const menu=page.getByRole('menu');
 await menu.waitFor();
 await page.keyboard.press('End');
 assert.match(await page.evaluate(()=>document.activeElement.textContent),/废纸篓/);
 await page.keyboard.press('Home');
 assert.equal(await page.evaluate(()=>document.activeElement.textContent),'新建文稿');
 await page.keyboard.press('Tab');
 await menu.waitFor({state:'hidden'});
 assert.equal(await locator('archive').evaluate(row=>row===document.activeElement),true);
 await page.keyboard.press('Shift+F10');await menu.waitFor();
 await page.setViewportSize({width:1430,height:980});await menu.waitFor({state:'hidden'});
 assert.equal(await locator('archive').evaluate(row=>row===document.activeElement),true);
 await locator('archive').evaluate(row=>row.dispatchEvent(new MouseEvent('contextmenu',{clientX:1429,clientY:979,bubbles:true,cancelable:true})));
 await menu.waitFor();
 await menu.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
 const menuBounds=await menu.boundingBox();
 assert.ok(menuBounds.x>=8&&menuBounds.y>=8&&menuBounds.x+menuBounds.width<=1423&&menuBounds.y+menuBounds.height<=973,JSON.stringify(menuBounds));
 await page.keyboard.press('Escape');

 checks.push('file-tree typeahead, empty folders, menu Home/End/Tab and resize dismissal');

 assert.equal(await page.locator('.sidebar-sections,#current-file-section,[data-tree-create]').count(),0);
 await locator('').click();
 assert.equal(await locator('draft.md').count(),0);
 const selectCurrent=page.getByRole('button',{name:'定位当前文稿'});
 const totalOpened=await page.evaluate(()=>window.__commands.filter(m=>m.command==='openWorkspaceFile').length);
 await selectCurrent.click();
 await locator('draft.md').waitFor({state:'visible'});
 assert.equal(await locator('draft.md').getAttribute('aria-selected'),'true');
 assert.equal(await locator('draft.md').evaluate(el=>el===document.activeElement),true);
 assert.equal(await page.evaluate(()=>window.__commands.filter(m=>m.command==='openWorkspaceFile').length),totalOpened);

 await page.locator('.cm-content').click();await page.keyboard.press('End');await page.keyboard.type(' edited');const before=await page.evaluate(()=>window.mokune.snapshot());
 await locator('draft.md').click({button:'right'});await page.getByRole('menuitem',{name:'重命名',exact:true}).click();await page.locator('.tree-name-input').fill('写作.md');await page.locator('.tree-name-input').press('Enter');await locator('写作.md').waitFor();
 const after=await page.evaluate(()=>window.mokune.snapshot());assert.equal(after.raw,before.raw);assert.deepEqual(after.selection,before.selection);assert.equal(after.revision,before.revision);assert.equal(await page.locator('#filename').textContent(),'写作.md');assert.ok(await page.evaluate(()=>window.__commands.some(m=>m.command==='draft'&&m.raw.includes('edited'))));checks.push('renaming an unsaved document preserves raw bytes, selection, revision and recovery draft');
 await page.locator('.cm-content').click();await page.keyboard.press('Meta+z');assert.equal((await page.evaluate(()=>window.mokune.snapshot())).raw,raw);checks.push('undo history survives a path-only relocation');
 await locator('notes').click({button:'right'});await page.getByRole('menuitem',{name:'新建文件夹',exact:true}).click();await page.locator('.tree-name-input').fill('中文资料');await page.locator('.tree-name-input').press('Enter');await locator('notes/中文资料').waitFor();checks.push('new folders are created inside the selected folder and revealed');
 await locator('notes/中文资料').click({button:'right'});await page.getByRole('menuitem',{name:'新建文稿',exact:true}).click();await page.locator('.tree-name-input').fill('新札记.md');await page.locator('.tree-name-input').press('Enter');await locator('notes/中文资料/新札记.md').waitFor();checks.push('inline creation uses the intended nested parent and Unicode names');
 const transfer=await page.evaluateHandle(()=>new DataTransfer());await locator('写作.md').dispatchEvent('dragstart',{dataTransfer:transfer});await page.evaluate(()=>{window.__dirs.notes.push({id:'notes/during-drag.md',name:'during-drag.md',kind:'file'});window.__refresh();});await page.waitForTimeout(70);assert.equal(await locator('notes/during-drag.md').count(),0);await locator('写作.md').dispatchEvent('dragend',{dataTransfer:transfer});await locator('notes/during-drag.md').waitFor();checks.push('filesystem refresh waits until a drag finishes, keeping the dragged DOM stable');
 await locator('写作.md').dragTo(locator('archive'));await locator('archive/写作.md').waitFor();assert.equal((await page.evaluate(()=>window.mokune.snapshot())).raw,raw);checks.push('dragging a document to a folder sends a scoped move and keeps its buffer');
 await locator('archive').click();
 assert.equal(await locator('archive/写作.md').count(),0);
 await selectCurrent.click();
 await locator('archive/写作.md').waitFor({state:'visible'});
 assert.equal(await locator('archive').getAttribute('aria-expanded'),'true');
 assert.equal(await locator('archive/写作.md').getAttribute('aria-selected'),'true');
 checks.push('locating the current file reopens its collapsed folder and keeps the document selected');
 await locator('archive/写作.md').focus();await page.keyboard.press('F2');await page.locator('.tree-name-input').fill('duplicate.md');await page.locator('.tree-name-input').press('Enter');await page.waitForFunction(()=>document.querySelector('#tree-status').textContent.includes('同名'));assert.equal(await page.locator('.tree-name-input').isEnabled(),true);await page.locator('.tree-name-input').press('Escape');assert.equal(await locator('archive/写作.md').count(),1);checks.push('name collisions retain the original item and let the user correct or cancel');
 await locator('notes').click({button:'right'});await page.getByRole('menuitem',{name:'新建文稿',exact:true}).click();await page.locator('.tree-name-input').fill('正在命名.md');await page.evaluate(()=>{window.__dirs.notes.push({id:'notes/external.md',name:'external.md',kind:'file'});window.__refresh();});await page.waitForTimeout(70);assert.equal(await page.locator('.tree-name-input').inputValue(),'正在命名.md');await page.locator('.tree-name-input').press('Escape');await locator('notes/external.md').waitFor();checks.push('external refresh waits for inline naming and applies after cancellation');
 await page.locator('.cm-content').click();await page.evaluate(()=>document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})));const composing=await page.evaluate(()=>window.mokune.snapshot());await page.evaluate(()=>{window.__dirs.notes.push({id:'notes/ime.md',name:'ime.md',kind:'file'});window.__refresh();});await page.waitForTimeout(70);assert.equal(await locator('notes/ime.md').count(),0);await page.evaluate(()=>document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));await locator('notes/ime.md').waitFor();assert.deepEqual((await page.evaluate(()=>window.mokune.snapshot())).selection,composing.selection);checks.push('filesystem refresh is deferred during Chinese composition without selection changes');
 await page.locator('#outline-mini').hover();await page.waitForFunction(()=>getComputedStyle(document.getElementById('outline-panel')).opacity==='1');await page.screenshot({path:'docs/design/implementation/16-navigation-refined.png'});await page.mouse.move(600,100);await page.waitForTimeout(550);await page.locator('#outline-mini').hover();await page.waitForFunction(()=>getComputedStyle(document.getElementById('outline-panel')).opacity==='1');checks.push('the lighter outline opens fully and reopens across repeated hover transitions');
 await page.locator('#outline-close').click();await locator('notes').click({button:'right'});await page.getByRole('menuitem',{name:'新建文稿',exact:true}).click();await page.locator('.tree-name-input').fill('小想法.md');await page.screenshot({path:'docs/design/implementation/17-tree-inline-create.png'});await page.locator('.tree-name-input').press('Escape');
 const longName='年度技术分享会的完整记录与后续整理事项.md';
 await page.evaluate(name=>{
  window.__dirs.notes.push({id:'notes/'+name,name,kind:'file'});
  window.__refresh();
 },longName);
 const longRow=locator('notes/'+longName);
 const base=longRow.locator('.tree-basename'),moving=longRow.locator('.tree-name-text');
 await longRow.waitFor();
 assert.equal(await base.evaluate(node=>node.scrollWidth>node.clientWidth),true);
 await longRow.hover();
 const extension=longRow.locator('.tree-extension'),fixedX=(await extension.boundingBox()).x;
 await page.waitForFunction(()=>[...document.querySelectorAll('.tree-name-text')].some(node=>{
  const transform=getComputedStyle(node).transform;
  return transform!=='none'&&new DOMMatrix(transform).m41 < -10;
 }));
 const cycle=await moving.evaluate(node=>{
  const [animation]=node.getAnimations();
  const timing=animation.effect.getTiming();
  const frames=animation.effect.getKeyframes();
  animation.pause();
  function position(time){
   animation.currentTime=time;
   return new DOMMatrix(getComputedStyle(node).transform).m41;
  }
  const end=frames[2].offset*timing.duration;
  const distance=position(end);
  return {
   repeats:timing.iterations===Infinity,
   startsStill:position(999)===0,
   movesAfterPause:position(1100)<0,
   holdsEnd:Math.abs(position(end+999)-distance)<.1,
   returnsSmoothly:position(end+1140)>distance&&position(end+1140)<0,
   pausesAtNextStart:Math.abs(position(timing.duration+999))<.1,
   movesInNextCycle:position(timing.duration+1100)<0
  };
 });
 assert.deepEqual(cycle,{repeats:true,startsStill:true,movesAfterPause:true,holdsEnd:true,returnsSmoothly:true,pausesAtNextStart:true,movesInNextCycle:true});
 assert.ok(Math.abs((await extension.boundingBox()).x-fixedX)<1);
 await page.mouse.move(600,100);
 assert.equal(await moving.evaluate(node=>getComputedStyle(node).transform),'none');
 await locator('notes/ime.md').hover();
 assert.equal(await locator('notes/ime.md .is-scrolling').count(),0);
 await longRow.click({button:'right'});
 await page.getByRole('menuitem',{name:'重命名',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.mouse.move(600,100);
 await longRow.hover();
 assert.equal(await longRow.locator('.is-scrolling').count(),0);
 checks.push('truncated names scroll on hover, keep file extensions fixed, reset on leave and respect reduced motion');
 const nested=locator('notes/中文资料');
 assert.equal(await nested.getAttribute('aria-expanded'),'true');
 await locator('notes').focus();await page.keyboard.press('F2');await page.locator('.tree-name-input').fill('整理 文档');
 await page.evaluate(()=>window.__refresh());
 await page.locator('.tree-name-input').press('Enter');
 const renamed=locator('整理 文档'),nestedRenamed=locator('整理 文档/中文资料'),renamedChild=locator('整理 文档/中文资料/新札记.md');
 await renamedChild.waitFor();assert.equal(await renamed.getAttribute('aria-expanded'),'true');
 assert.equal(await nestedRenamed.getAttribute('aria-expanded'),'true');
 assert.equal(await locator('notes').count(),0);
 assert.equal(await renamed.evaluate(row=>row===document.activeElement),true);
 checks.push('renaming an expanded directory retains its open descendants and restores focus despite an older pending refresh');

 const current=locator('archive/写作.md');
 await renamed.focus();await page.keyboard.press('ArrowRight');
 assert.equal(await current.getAttribute('aria-current'),'true');
 assert.equal(await nestedRenamed.evaluate(row=>row===document.activeElement&&getComputedStyle(row).outlineStyle==='solid'),true);
 assert.equal(await page.locator('.tree-item[tabindex="0"]').count(),1);
 await page.keyboard.press('ArrowRight');
 assert.equal(await renamedChild.evaluate(row=>row===document.activeElement),true);
 await page.keyboard.press('Shift+F10');
 assert.equal(await page.getByRole('menu',{name:'新札记.md',exact:true}).isVisible(),true);
 assert.match(await menu.locator('.tree-menu-location').textContent(),/中文资料/);
 await menu.getByRole('menuitem',{name:'复制相对路径',exact:true}).click();
 await page.locator('#tree-status').getByText('已复制相对路径').waitFor();
 await renamedChild.click({button:'right'});
 await menu.getByRole('menuitem',{name:'复制完整路径',exact:true}).click();
 await page.locator('#tree-status').getByText('已复制完整路径').waitFor();
 const copies=await page.evaluate(()=>window.__commands.filter(m=>m.command==='copyWorkspacePath').map(({path,absolute,workspaceToken})=>({path,absolute,workspaceToken})));
 assert.deepEqual(copies,[false,true].map(absolute=>({path:'整理 文档/中文资料/新札记.md',absolute,workspaceToken:'workspace'})));
 assert.equal(await renamedChild.evaluate(row=>row===document.activeElement),true);
 checks.push('keyboard focus stays distinct from the current file; both path formats preserve spaces and Unicode');

 await renamedChild.click({button:'right'});await menu.getByRole('menuitem',{name:'新建文稿',exact:true}).click();
 await page.locator('.tree-name-input').fill('从文稿新建.md');await page.locator('.tree-name-input').press('Enter');
 await locator('整理 文档/中文资料/从文稿新建.md').waitFor();
 await page.locator('.files-scroll').evaluate(element=>element.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:110,clientY:770})));
 assert.equal(await page.getByRole('menu',{name:'Mokune Notes',exact:true}).isVisible(),true);
 await menu.getByRole('menuitem',{name:'新建文件夹',exact:true}).click();
 await page.locator('.tree-name-input').fill('根目录创建');await page.locator('.tree-name-input').press('Enter');
 await locator('根目录创建').waitFor();
 checks.push('context menus identify their file or root and creation reaches the displayed parent');

 const collapse=page.getByRole('button',{name:'折叠全部目录',exact:true});
 await collapse.click();
 assert.equal(await collapse.isDisabled(),true);
 assert.equal(await locator('').getAttribute('aria-expanded'),'true');
 assert.equal(await page.locator('.tree-item[aria-expanded=true]').count(),1);
 assert.equal(await page.locator('.tree-item.current').count(),0);
 await page.evaluate(()=>window.__refresh());await page.waitForTimeout(75);
 assert.equal(await page.locator('.tree-item[aria-expanded=true]').count(),1);
 await selectCurrent.click();await current.waitFor();
 assert.equal(await page.locator('.tree-item[aria-expanded=true]').count(),2);
 assert.equal(await current.evaluate(row=>row===document.activeElement),true);
 checks.push('collapse all leaves the root visible and locate reopens only the current path');
 await current.click({button:'right'});await menu.getByRole('menuitem',{name:'在预览标签中打开',exact:true}).click();
 const peek=await page.evaluate(()=>window.__commands.findLast(m=>m.command==='openWorkspaceFile'));
 assert.equal(peek.preview,true);assert.equal(peek.path,'archive/写作.md');
 checks.push('the file tree preview action targets the file at its current workspace-relative path');

 await page.locator('.cm-content').click();await page.keyboard.press('End');await page.keyboard.insertText('尚未保存');
 const draft=await page.evaluate(()=>window.mokune.snapshot()),close=page.getByRole('button',{name:'关闭文件夹',exact:true}),confirmation=page.getByRole('dialog',{name:'关闭文件夹？'});
 await close.click();await confirmation.waitFor();
 assert.match(await confirmation.textContent(),/已打开的标签和未保存的修改会保留/);
 assert.equal(await confirmation.getByRole('button',{name:'取消'}).evaluate(node=>node===document.activeElement),true);
 await page.keyboard.press('Escape');await confirmation.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.__commands.some(m=>m.command==='closeFolder')),false);
 await close.click();await confirmation.getByRole('button',{name:'关闭文件夹',exact:true}).click();
 await page.locator('#folder-empty').waitFor();assert.deepEqual(await page.evaluate(()=>window.mokune.snapshot()),draft);
 await page.keyboard.press('Meta+Shift+f');assert.match(await page.locator('.workspace-search-status').textContent(),/先打开文件夹/);
 checks.push('cancel keeps the tree and confirmation clears the workspace scope while retaining the exact edited buffer');
 assert.deepEqual(errors,[]);checks.push('no runtime errors');await writeFile('docs/WORKSPACE-TEST-RESULTS.json',JSON.stringify({checks,errors},null,2));console.log('Workspace browser checks passed: '+checks.length);
}finally{await browser.close();}
