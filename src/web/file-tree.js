const icons={folder:'<path d="M3 6.5h6l2 2h10v10.5H3z"/><path d="M3 6.5V5h6l2 2h8v1.5"/>',file:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h4M9 12h6M9 16h5"/>',chevron:'<path d="m9 5 7 7-7 7"/>'};
const icon=name=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.innerHTML=icons[name];return svg;};
const parentOf=path=>path.split('/').slice(0,-1).join('/');
const remap=(path,from,to)=>path===from?to:path.startsWith(from+'/')?to+path.slice(from.length):path;
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
function treeName(row,node){
  const name=document.createElement('span');
  name.className='tree-name';
  const base=document.createElement('span'),text=document.createElement('span');
  base.className='tree-basename';
  text.className='tree-name-text';
  const dot=node.kind==='file'?node.name.lastIndexOf('.'):-1;
  text.textContent=dot>0?node.name.slice(0,dot):node.name;
  base.append(text);
  name.append(base);
  if(dot>0){
    const extension=document.createElement('span');
    extension.className='tree-extension';
    extension.textContent=node.name.slice(dot);
    name.append(extension);
  }

  let animation;
  const reset=()=>{
    animation?.cancel();
    animation=undefined;
    base.classList.remove('is-scrolling');
  };
  row.addEventListener('pointerenter',event=>{
    if(event.pointerType!=='mouse'||reducedMotion.matches)return;
    const distance=base.scrollWidth-base.clientWidth;
    if(distance<=1)return;
    base.classList.add('is-scrolling');
    const pause=1000,travel=Math.max(750,distance*17),rewind=280;
    const duration=pause+travel+pause+rewind;
    const start='translateX(0)',end=`translateX(${-distance}px)`;
    animation=text.animate([
      {offset:0,transform:start},
      {offset:pause/duration,transform:start},
      {offset:(pause+travel)/duration,transform:end},
      {offset:(duration-rewind)/duration,transform:end,easing:'ease-in-out'},
      {offset:1,transform:start}
    ],{duration,iterations:Infinity});
  });
  row.addEventListener('pointerleave',reset);
  row.addEventListener('pointerdown',reset);
  row.addEventListener('dragstart',reset);
  return name;
}
export function createFileTree({send,getView,isComposing,copyPath,openPreview}) {
  const tree=document.getElementById('file-tree'),empty=document.getElementById('folder-empty'),status=document.getElementById('tree-status'),locateButton=document.getElementById('locate-current-file'),scroller=tree.closest('.files-scroll');
  reducedMotion.addEventListener('change',()=>{
    if(!reducedMotion.matches)return;
    for(const base of tree.querySelectorAll('.tree-basename.is-scrolling')){
      base.querySelector('.tree-name-text').getAnimations().forEach(animation=>animation.cancel());
      base.classList.remove('is-scrolling');
    }
  });
  const collapseButton=document.getElementById('collapse-folders'),closeButton=document.getElementById('close-folder');
  const closeDialog=document.createElement('dialog');closeDialog.id='close-workspace';closeDialog.setAttribute('aria-labelledby','close-workspace-title');closeDialog.setAttribute('aria-describedby','close-workspace-description');
  closeDialog.innerHTML='<h2 id="close-workspace-title">关闭文件夹？</h2><p id="close-workspace-name"></p><p id="close-workspace-description">文件树、快速打开和全局查找将退出这个文件夹。已打开的标签和未保存的修改会保留。</p><form method="dialog"><button value="cancel" autofocus>取消</button><button value="close">关闭文件夹</button></form>';
  document.body.append(closeDialog);
  const cache=new Map(),expanded=new Set(['']),requests=new Map(),mutations=new Map();
  let token=null,rootName='',currentPath=null,serial=0,selected='',edit=null,deferred=null,generation=0,locating=0,dragged=null,dragTimer,menu,typeahead='',lastTyped=0;
  let renderedRows=new Map();
  const nodes=()=>[...tree.querySelectorAll('.tree-item')],find=path=>renderedRows.get(path)?.row;
  const busy=()=>isComposing(getView())||!!edit||!!dragged;
  function error(message){status.textContent=message;}
  function hideMenu(returnTo){
    menu?.remove();menu=null;
    if(returnTo!==undefined)find(returnTo)?.focus({preventScroll:true});
  }
  async function copyNodePath(path,absolute){
    if(!token||busy())return;
    const owner=token;
    hideMenu(path);
    try{await copyPath({path,absolute,workspaceToken:owner});if(owner===token)error(absolute?'已复制完整路径':'已复制相对路径');}
    catch(e){if(owner===token)error(e.message);}
  }
  function mutate(operation,values={}) {
    if(isComposing(getView()))return;
    const id='mutation-'+(++serial);mutations.set(id,{operation,token,...values});send('workspaceMutation',{id,operation,workspaceToken:token,...values});return id;
  }
  function finishEdit(focusPath){edit=null;render();if(focusPath!==undefined)find(focusPath)?.focus({preventScroll:true});flush();}
  function begin(operation,path=selected) {
    if(['trash','reveal','restoreTrash'].includes(operation)){hideMenu(path);mutate(operation,{path});return;}
    hideMenu();if(!token||isComposing(getView()))return;error('');
    const parent=operation==='rename'?parentOf(path):(find(path)?.dataset.kind==='folder'?path:parentOf(path));
    if(operation==='rename'&&!path)return;
    expanded.add(parent);edit={operation,path,parent,value:operation==='rename'?path.split('/').at(-1):operation==='createFile'?'未命名.md':'新建文件夹'};render();
    const input=tree.querySelector('.tree-name-input');input?.focus();input?.setSelectionRange(0,operation==='createFile'?edit.value.length-3:edit.value.length);
    if(!cache.has(parent))read(parent).then(()=>{if(!edit)render();}).catch(e=>error(e.message));
  }
  function editor(depth,node) {
    let namingComposition=false;
    const li=document.createElement('li');li.className='tree-edit-row';li.style.setProperty('--depth',depth);li.setAttribute('role','none');
    const form=document.createElement('form');form.className='tree-edit-form';const input=document.createElement('input');input.className='tree-name-input';input.value=edit.value;input.setAttribute('aria-label',edit.operation==='rename'?'重命名':'新项目名称');input.autocomplete='off';input.spellcheck=false;input.addEventListener('compositionstart',()=>namingComposition=true);input.addEventListener('compositionend',()=>setTimeout(()=>namingComposition=false,0));
    input.addEventListener('input',()=>edit&&(edit.value=input.value));input.addEventListener('keydown',event=>{if(event.isComposing||event.keyCode===229)return;if(event.key==='Escape'){event.preventDefault();finishEdit();find(node?.id||selected)?.focus();}});
    const submit=document.createElement('button');submit.type='submit';submit.textContent='✓';submit.title='确认';submit.setAttribute('aria-label','确认名称');
    const cancel=document.createElement('button');cancel.type='button';cancel.textContent='×';cancel.title='取消';cancel.setAttribute('aria-label','取消编辑名称');cancel.onclick=finishEdit;
    form.addEventListener('submit',event=>{event.preventDefault();if(!edit||namingComposition||input.matches(':disabled')||event.isComposing)return;const value=input.value;if(!value.trim()){error('请填写名称。');return;}const state={...edit};const id=mutate(state.operation,{path:state.path,parent:state.parent,name:value});if(id){edit.pending=id;input.disabled=true;submit.disabled=true;cancel.disabled=true;}});
    form.append(input,submit,cancel);li.append(form);return li;
  }
  function makeRow(node,depth) {
    const li=document.createElement('li');li.setAttribute('role','none');
    const row=document.createElement('div');row.className='tree-item'+(node.kind==='folder'?' folder':'');row.dataset.path=node.id;row.dataset.kind=node.kind;row.style.setProperty('--depth',depth-1);row.setAttribute('role','treeitem');row.setAttribute('aria-level',depth);row.tabIndex=-1;row.title=node.id||rootName;
    row.setAttribute('aria-label',node.name);
    const arrow=document.createElement('span');arrow.className='tree-chevron';if(node.kind==='folder')arrow.append(icon('chevron'));
    const symbol=document.createElement('span');symbol.className='tree-symbol';symbol.append(icon(node.kind));
    row.append(arrow,symbol,treeName(row,node));
    const more=document.createElement('button');more.className='tree-more';more.type='button';more.textContent='⋯';more.tabIndex=-1;more.setAttribute('aria-label','操作 '+node.name);more.onclick=event=>{event.stopPropagation();showMenu(node,more.getBoundingClientRect());};row.append(more);
    row.addEventListener('click',()=>{selected=node.id;hideMenu();if(!edit)activate(node);});row.addEventListener('contextmenu',event=>{event.preventDefault();showMenu(node,{left:event.clientX,bottom:event.clientY});});
    row.draggable=!!node.id;
    row.addEventListener('dragstart',event=>{if(busy()){event.preventDefault();return;}hideMenu();dragged={path:node.id,token};event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-mokune-path',JSON.stringify(dragged));row.classList.add('dragging');});
    row.addEventListener('dragend',()=>{dragged=null;clearTimeout(dragTimer);tree.querySelectorAll('.drop-target,.dragging').forEach(e=>e.classList.remove('drop-target','dragging'));flush();});
    row.addEventListener('dragover',event=>{const target=node.kind==='folder'?node.id:parentOf(node.id);if(!dragged||dragged.token!==token||target===dragged.path||target.startsWith(dragged.path+'/')||target===parentOf(dragged.path))return;event.preventDefault();event.dataTransfer.dropEffect='move';row.classList.add('drop-target');});
    row.addEventListener('dragleave',()=>{row.classList.remove('drop-target');clearTimeout(dragTimer);dragTimer=null;});
    row.addEventListener('drop',event=>{event.preventDefault();event.stopPropagation();clearTimeout(dragTimer);dragTimer=null;row.classList.remove('drop-target');if(!dragged||dragged.token!==token)return;const parent=node.kind==='folder'?node.id:parentOf(node.id);mutate('move',{path:dragged.path,parent});dragged=null;});
    li.append(row);
    return {li,row,name:node.name,kind:node.kind,list:null,note:null};
  }
  function reconcile(parent,children){
    const wanted=new Set(children);
    for(const child of [...parent.children]){
      if(!wanted.has(child))child.remove();
    }
    let next=parent.firstElementChild;
    for(const child of children){
      if(child===next)next=next.nextElementSibling;
      else parent.insertBefore(child,next);
    }
  }
  function render() {
    if(edit?.pending&&tree.querySelector('.tree-name-input'))return;
    const focus=document.activeElement?.closest?.('.tree-item')?.dataset.path,scroll=scroller.scrollTop;
    const previousTabStop=tree.querySelector('.tree-item[tabindex="0"]');
    tree.hidden=!token;empty.hidden=!!token;closeButton.hidden=!token;locateButton.disabled=!token||!currentPath;
    collapseButton.hidden=!token;collapseButton.disabled=![...expanded].some(Boolean);
    if(!token){tree.replaceChildren();renderedRows.clear();return;}
    const nextRows=new Map();
    function item(node,depth) {
      if(edit?.operation==='rename'&&edit.path===node.id)return editor(depth,node);
      let entry=renderedRows.get(node.id);
      if(!entry||entry.kind!==node.kind||entry.name!==node.name)entry=makeRow(node,depth);
      const {li,row}=entry,current=node.id===currentPath;
      nextRows.set(node.id,entry);
      if(row.classList.toggle('current',current)){
        if(!row.querySelector('.tree-current-dot')){
          const dot=document.createElement('span');dot.className='tree-current-dot';dot.setAttribute('aria-label','当前文稿');
          row.insertBefore(dot,row.lastElementChild);
        }
      }else row.querySelector('.tree-current-dot')?.remove();
      if(node.kind==='folder'){
        const open=expanded.has(node.id),ariaOpen=String(open);
        if(row.getAttribute('aria-expanded')!==ariaOpen)row.setAttribute('aria-expanded',ariaOpen);
        if(open){
          if(!entry.list){
            entry.list=document.createElement('ul');entry.list.setAttribute('role','group');
            entry.list.className='tree-children';entry.list.style.setProperty('--guide-depth',depth-1);
            li.append(entry.list);
          }
          const children=[];
          if(edit&&edit.operation!=='rename'&&edit.parent===node.id)children.push(editor(depth+1));
          const content=cache.get(node.id);
          if(content)for(const child of content)children.push(item(child,depth+1));
          if(!content||(!content.length&&!edit)){
            const label=content?'空文件夹':'正在读取…';
            if(!entry.note||entry.note.textContent!==label){
              entry.note=document.createElement('li');entry.note.className='tree-empty-folder';
              entry.note.setAttribute('role','none');entry.note.textContent=label;
              if(content)entry.note.style.setProperty('--depth',depth);
            }
            children.push(entry.note);
          }else entry.note=null;
          reconcile(entry.list,children);
        }else{
          entry.list?.remove();entry.list=null;entry.note=null;
        }
      }else{
        if(row.getAttribute('aria-selected')!==String(current))row.setAttribute('aria-selected',String(current));
        if(current&&!row.hasAttribute('aria-current'))row.setAttribute('aria-current','true');
        else if(!current)row.removeAttribute('aria-current');
      }
      return li;
    }
    reconcile(tree,[item({id:'',name:rootName,kind:'folder'},1)]);
    renderedRows=nextRows;
    scroller.scrollTop=scroll;
    const path=focus??selected;
    let target=find(path);
    for(let parent=path;!target&&parent;){parent=parentOf(parent);target=find(parent);}
    if(target){
      selected=target.dataset.path;
      if(previousTabStop&&previousTabStop!==target)previousTabStop.tabIndex=-1;
      target.tabIndex=0;
      if(focus!==undefined&&!edit&&document.activeElement!==target)target.focus({preventScroll:true});
    }
  }
  function read(path,force=false) {
    if(!force&&cache.has(path))return Promise.resolve(cache.get(path));
    const id='folder-'+(++serial),root=token;
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{requests.delete(id);reject(new Error('文件夹读取超时。'));},20000);requests.set(id,{resolve,reject,timer,root,generation});send('readDirectory',{id,path,workspaceToken:root});});
  }
  async function activate(node) {
    if(isComposing(getView()))return;
    if(node.kind==='file'){send('openWorkspaceFile',{path:node.id,workspaceToken:token});return;}
    if(expanded.has(node.id)){expanded.delete(node.id);render();return;}
    const owner=token;
    expanded.add(node.id);render();
    try{await read(node.id);if(token===owner&&!edit)render();}
    catch(e){if(token===owner){error(e.message);expanded.delete(node.id);if(!edit)render();}}
  }
  async function setWorkspace(payload) {
    if(edit||dragged||isComposing(getView())){deferred=payload;return;}
    const ticket=++generation,rootChanged=token!==payload.token,oldCurrent=currentPath;
    const focusFolderButton=rootChanged&&!payload.token&&document.activeElement===closeButton;
    if(rootChanged){
      hideMenu();if(closeDialog.open)closeDialog.close();
      error('');cache.clear();renderedRows.clear();expanded.clear();expanded.add('');selected='';
      for(const request of requests.values()){clearTimeout(request.timer);request.resolve([]);}requests.clear();
    }
    token=payload.token||null;rootName=payload.name||'';currentPath=payload.currentPath??null;if(payload.truncated)error('此层仅显示前 1,000 项。');
    if(token)cache.set('',payload.children||[]);
    if(rootChanged){
      render();
      if(focusFolderButton)empty.querySelector('[data-open-folder]').focus({preventScroll:true});
    }
    if(currentPath&&(rootChanged||oldCurrent!==currentPath))for(const path of ancestors(currentPath))expanded.add(path);
    const owner=token;
    for(const path of [...expanded].filter(Boolean).sort((a,b)=>a.split('/').length-b.split('/').length)){
      try{await read(path,!!payload.invalidate);}catch{expanded.delete(path);cache.delete(path);}if(token!==owner||ticket!==generation)return;
    }
    if(edit||dragged||isComposing(getView())){deferred=payload;return;}
    render();
    if(currentPath&&(rootChanged||oldCurrent!==currentPath))scrollToRow(find(currentPath));
  }
  function ancestors(path){
    const parts=path.split('/');
    return ['',...parts.slice(0,-1).map((_,i)=>parts.slice(0,i+1).join('/'))];
  }
  function scrollToRow(row){
    if(!row)return;
    const item=row.getBoundingClientRect(),viewport=scroller.getBoundingClientRect();
    if(item.top<viewport.top)scroller.scrollTop+=item.top-viewport.top;
    else if(item.bottom>viewport.bottom)scroller.scrollTop+=item.bottom-viewport.bottom;
  }
  async function locateCurrent(){
    if(!token||!currentPath||busy())return;
    const path=currentPath,ticket=generation,attempt=++locating,parents=ancestors(path);
    try{
      for(const parent of parents){
        if(parent)await read(parent);
        if(ticket!==generation||attempt!==locating||path!==currentPath||busy())return;
      }
    }catch(e){if(ticket===generation&&attempt===locating)error(e.message);return;}
    for(const parent of parents)expanded.add(parent);
    selected=path;
    render();
    const row=find(path);
    if(!row){error('当前文稿未出现在文件树中。');return;}
    scrollToRow(row);
    row.focus({preventScroll:true});
  }
  function collapseAll(){
    if(!token||busy())return;
    locating++;
    for(const path of [...expanded])if(path)expanded.delete(path);
    hideMenu();render();
    if(document.activeElement===collapseButton||document.activeElement===document.body)find('')?.focus({preventScroll:true});
  }
  function receive(payload) {
    const request=requests.get(payload.id);if(!request)return;clearTimeout(request.timer);requests.delete(payload.id);
    if(payload.error){request.reject(new Error(payload.error));return;}
    if(request.root===token&&request.generation===generation)cache.set(payload.path,payload.children||[]);if(payload.truncated)error('此层仅显示前 1,000 项。');request.resolve(payload.children||[]);
  }
  function result(payload) {
    const operation=mutations.get(payload.id);if(!operation)return;mutations.delete(payload.id);if(operation.token!==token)return;
    if(payload.error){error(payload.error);if(edit?.pending===payload.id){delete edit.pending;render();const input=tree.querySelector('input');input?.focus();}return;}
    if(payload.operation==='reveal')return;
    if(payload.operation==='restoreTrash'){error('已还原');return;}
    if(payload.operation==='trash'){for(const key of [...cache.keys()]){if(key===payload.path||key.startsWith(payload.path+'/'))cache.delete(key);else cache.set(key,cache.get(key).filter(node=>node.id!==payload.path));}for(const path of [...expanded])if(path===payload.path||path.startsWith(payload.path+'/'))expanded.delete(path);selected=payload.parent||'';render();error('已移入废纸篓');if(payload.canUndo){const undo=document.createElement('button');undo.className='tree-undo';undo.textContent='撤销';undo.onclick=()=>mutate('restoreTrash');status.append(' · ',undo);}return;}
    if(payload.operation==='rename'||payload.operation==='move'){
      if(payload.oldPath!==payload.path&&deferred?.token===token)deferred=null;
      const values=[...expanded].map(path=>remap(path,payload.oldPath,payload.path));expanded.clear();values.forEach(path=>expanded.add(path));
      const moved=[...cache.values()].flat().find(node=>node.id===payload.oldPath),entries=[...cache];cache.clear();
      for(const [path,children] of entries)cache.set(remap(path,payload.oldPath,payload.path),children.filter(node=>node.id!==payload.oldPath).map(node=>({...node,id:remap(node.id,payload.oldPath,payload.path)})));
      if(moved){const children=(cache.get(payload.parent)||[]).filter(node=>node.id!==payload.path);children.push({...moved,id:payload.path,name:payload.path.split('/').at(-1)});cache.set(payload.parent,children);}
      if(currentPath!==null)currentPath=remap(currentPath,payload.oldPath,payload.path);
    }
    if(payload.operation.startsWith('create')){const children=(cache.get(payload.parent)||[]).filter(node=>node.id!==payload.path);children.push({id:payload.path,name:payload.path.split('/').at(-1),kind:payload.operation==='createFolder'?'folder':'file'});cache.set(payload.parent,children);if(payload.operation==='createFolder')cache.set(payload.path,[]);}
    selected=payload.path;expanded.add(payload.parent||'');if(payload.operation==='createFolder')expanded.add(payload.path);
    error(payload.message||(payload.operation==='move'?'已移动':payload.operation==='rename'?'已重命名':payload.operation==='createFolder'?'已新建文件夹':'已新建文稿'));
    if(edit?.pending===payload.id)finishEdit(document.activeElement===document.body||tree.contains(document.activeElement)?payload.path:undefined);
    else render();
  }
  function showMenu(node,rect) {
    hideMenu();if(busy())return;selected=node.id;menu=document.createElement('div');menu.className='tree-menu';menu.setAttribute('role','menu');
    const heading=document.createElement('div');heading.className='tree-menu-heading';heading.id='tree-menu-target';heading.textContent=node.id.split('/').at(-1)||rootName;heading.title=node.id||rootName;
    menu.setAttribute('aria-labelledby',heading.id);menu.append(heading);
    if(node.kind==='file'){
      const parent=parentOf(node.id),location=document.createElement('div');
      location.className='tree-menu-location';location.textContent='新建位置 · '+(parent.split('/').at(-1)||rootName);location.title=parent||rootName;menu.append(location);
    }
    const actions=[...(node.kind==='file'?[['在预览标签中打开','openPreview']]:[]),['新建文稿','createFile'],['新建文件夹','createFolder'],...(node.id?[['重命名','rename']]:[]),['复制相对路径','copyRelative'],['复制完整路径','copyAbsolute'],['在 Finder 中显示','reveal'],...(node.id?[['移入废纸篓…','trash']]:[])];
    actions.forEach(([label,operation])=>{const button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=label;button.onclick=()=>{
      if(operation==='copyRelative'||operation==='copyAbsolute')copyNodePath(node.id,operation==='copyAbsolute');
      else if(operation==='openPreview'){if(!busy()){hideMenu(node.id);openPreview({path:node.id,workspaceToken:token});}}
      else begin(operation,node.id);
    };menu.append(button);});
    document.body.append(menu);
    const edge=8;
    menu.style.left=Math.max(edge,Math.min(rect.left,innerWidth-menu.offsetWidth-edge))+'px';
    menu.style.top=Math.max(edge,Math.min(rect.bottom+4,innerHeight-menu.offsetHeight-edge))+'px';
    menu.querySelector('button').focus({preventScroll:true});
    menu.onkeydown=event=>{
      if(event.key==='Escape'||event.key==='Tab'){
        event.preventDefault();
        hideMenu(node.id);
        return;
      }
      const buttons=[...menu.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
      let target;
      if(event.key==='Home')target=buttons[0];
      else if(event.key==='End')target=buttons.at(-1);
      else if(event.key==='ArrowDown'||event.key==='ArrowUp')target=buttons[(i+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length];
      if(target){event.preventDefault();target.focus();}
    };
  }
  document.addEventListener('pointerdown',event=>{if(menu&&!menu.contains(event.target))hideMenu();});
  function dismissDisplacedMenu(){
    if(!menu)return;
    const restore=menu.contains(document.activeElement);
    hideMenu();
    if(restore)find(selected)?.focus({preventScroll:true});
  }
  scroller.addEventListener('scroll',dismissDisplacedMenu,{passive:true});
  window.addEventListener('resize',dismissDisplacedMenu);
  tree.addEventListener('focusin',event=>{const target=event.target.closest('.tree-item');if(target){selected=target.dataset.path;nodes().forEach(row=>row.tabIndex=row===target?0:-1);}});
  tree.addEventListener('keydown',event=>{
    if(event.target.matches('input')||event.isComposing||event.keyCode===229||busy())return;const row=event.target.closest('.tree-item');if(!row)return;const list=nodes(),index=list.indexOf(row),path=row.dataset.path;let target;
    if(event.metaKey&&event.key==='Backspace'&&path){event.preventDefault();begin('trash',path);return;}
    if(event.metaKey||event.ctrlKey||event.altKey)return;
    if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){
      event.preventDefault();showMenu({id:path,kind:row.dataset.kind},row.getBoundingClientRect());return;
    }
    if(event.key==='F2'){event.preventDefault();begin('rename',path);return;}
    if(event.key==='ArrowDown')target=list[Math.min(index+1,list.length-1)];else if(event.key==='ArrowUp')target=list[Math.max(index-1,0)];else if(event.key==='Home')target=list[0];else if(event.key==='End')target=list.at(-1);
    else if(event.key==='ArrowRight'&&row.dataset.kind==='folder'){if(!expanded.has(path))activate({id:path,kind:'folder'});else {const next=list[index+1];if(next&&parentOf(next.dataset.path)===path)target=next;}}
    else if(event.key==='ArrowLeft'){if(row.dataset.kind==='folder'&&expanded.has(path))activate({id:path,kind:'folder'});else target=find(parentOf(path));}
    else if(event.key==='Enter'||event.key===' '){activate({id:path,kind:row.dataset.kind});}
    else if(event.key.length===1&&!event.metaKey&&!event.ctrlKey&&!event.altKey){
      const now=Date.now(),letter=event.key.normalize('NFC').toLocaleLowerCase();
      typeahead=now-lastTyped<700&&typeahead!==letter?typeahead+letter:letter;
      lastTyped=now;
      const ordered=[...list.slice(index+1),...list.slice(0,index+1)];
      target=ordered.find(item=>item.querySelector('.tree-name').textContent.normalize('NFC').toLocaleLowerCase().startsWith(typeahead));
    }else return;
    event.preventDefault();if(target){target.focus({preventScroll:true});scrollToRow(target);}
  });
  locateButton.addEventListener('click',locateCurrent);
  collapseButton.addEventListener('click',collapseAll);
  scroller.addEventListener('contextmenu',event=>{
    if(!token||event.target.closest('.tree-item,.tree-edit-row'))return;
    event.preventDefault();showMenu({id:'',kind:'folder'},{left:event.clientX,bottom:event.clientY});
  });
  document.querySelectorAll('[data-open-folder]').forEach(button=>button.addEventListener('click',()=>send('openFolder')));
  closeButton.addEventListener('click',()=>{
    if(!token||busy()||document.querySelector('dialog[open]'))return;
    hideMenu();closeDialog.returnValue='cancel';
    closeDialog.querySelector('#close-workspace-name').textContent=rootName;
    closeDialog.dataset.token=token;
    closeDialog.showModal();
  });
  closeDialog.addEventListener('close',()=>{
    if(closeDialog.returnValue!=='close'||closeDialog.dataset.token!==token||!token||busy())return;
    send('closeFolder',{workspaceToken:token});
  });
  document.querySelector('.cm-content')?.addEventListener('compositionend',()=>{if(deferred){const p=deferred;deferred=null;setWorkspace(p);}});
  function flush(){if(deferred&&!busy()){const p=deferred;deferred=null;setWorkspace(p);}}
  render();return {setWorkspace,receive,result,error,flush,setDocument:()=>{currentPath=null;if(!edit)render();}};
}
