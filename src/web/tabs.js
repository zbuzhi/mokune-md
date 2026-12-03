import {moveTabOrder} from './tab-model.mjs';
export function createTabs({select,close,reopen,showClosed,keepPreview,pin=()=>{},reorder=()=>{},closeGroup=()=>{},canInteract=()=>true,focusEditor=()=>{}}){
 const root=document.createElement('nav');root.id='document-tabs';root.hidden=true;root.setAttribute('aria-label','文稿标签');document.querySelector('.toolbar').after(root);
 const strip=document.createElement('div');strip.className='document-tab-strip';strip.setAttribute('role','tablist');strip.setAttribute('aria-label','文稿标签');
 const history=document.createElement('div');history.className='tab-history';history.hidden=true;
 const rows=new Map(),restore=document.createElement('button'),browse=document.createElement('button');
 restore.type='button';restore.className='reopen-tab';restore.textContent='↶';restore.title='恢复关闭的标签 · ⌘⇧T';restore.setAttribute('aria-label','恢复关闭的标签');restore.onclick=()=>{if(allowed())reopen();};
 browse.type='button';browse.className='closed-tabs-button';browse.textContent='▾';browse.title='最近关闭的标签';browse.setAttribute('aria-label',browse.title);browse.setAttribute('aria-haspopup','dialog');browse.setAttribute('aria-expanded','false');browse.onclick=()=>{if(allowed()||browse.getAttribute('aria-expanded')==='true')showClosed(browse);};
 history.append(restore,browse);root.append(strip,history);
 const tooltip=document.createElement('div');tooltip.className='tab-path-tooltip';tooltip.setAttribute('role','tooltip');tooltip.hidden=true;document.body.append(tooltip);
 let items=[],activeID=null,canReopen=false,hasHistory=false,menu=null,dragging=null,busy=false,keyboardTarget=null,tooltipTimer,tooltipTab;
 const allowed=()=>!busy&&canInteract();
 function hidePath(){clearTimeout(tooltipTimer);tooltip.hidden=true;tooltipTab=null;}
 function queuePath(nodes){
  hidePath();if(!allowed()||menu||dragging||!nodes.path)return;
  tooltipTab=nodes;
  tooltipTimer=setTimeout(()=>{
   if(!allowed()||!nodes.row.isConnected||!nodes.row.matches(':hover,:focus-within'))return;
   const row=nodes.row.getBoundingClientRect(),viewport=strip.getBoundingClientRect();
   if(row.right<=viewport.left||row.left>=viewport.right)return;
   tooltip.textContent=nodes.path;tooltip.hidden=false;
   tooltip.style.left=Math.max(8,Math.min(Math.max(row.left,viewport.left),innerWidth-tooltip.offsetWidth-8))+'px';
   tooltip.style.top=Math.max(8,Math.min(row.bottom+4,innerHeight-tooltip.offsetHeight-8))+'px';
  },380);
 }
 function revealActive(){
  hidePath();
  const row=rows.get(activeID)?.row;
  if(!row||root.hidden)return;
  const left=row.offsetLeft,right=left+row.offsetWidth,visibleLeft=strip.scrollLeft,visibleRight=visibleLeft+strip.clientWidth;
  if(left<visibleLeft)strip.scrollLeft=left;
  else if(right>visibleRight)strip.scrollLeft=right-strip.clientWidth;
 }
 const sizing=new ResizeObserver(revealActive);sizing.observe(strip);
 function endDrag(){dragging=null;root.querySelectorAll('.dragging,.tab-drop-before,.tab-drop-after').forEach(row=>row.classList.remove('dragging','tab-drop-before','tab-drop-after'));}
 function hideMenu(focus=false){const id=menu?.dataset.tab;menu?.remove();menu=null;if(focus)rows.get(id)?.tab.focus({preventScroll:true});}
 function ordered(ids){if(!allowed()||ids.every((id,i)=>items[i]?.id===id))return;const byID=new Map(items.map(item=>[item.id,item]));render(ids.map(id=>byID.get(id)),activeID,canReopen,hasHistory);reorder(ids);}
 function move(id,direction){const at=items.findIndex(item=>item.id===id),target=items[at+direction];if(target)ordered(moveTabOrder(items,id,target.id,direction>0));}
 function showMenu(id,point){
  if(!allowed())return;hidePath();hideMenu();const item=items.find(item=>item.id===id);if(!item)return;const at=items.indexOf(item);menu=document.createElement('div');menu.className='tab-context-menu';menu.dataset.tab=id;menu.setAttribute('role','menu');menu.setAttribute('aria-label',item.name+' 标签操作');
  const actions=[...(item.preview?[['保留预览标签',()=>keepPreview(id)]]:[]),[item.pinned?'取消固定':'固定标签',()=>pin(id,!item.pinned)],['向左移动',()=>move(id,-1),at===0||!!items[at-1]?.pinned!==!!item.pinned],['向右移动',()=>move(id,1),at===items.length-1||!!items[at+1]?.pinned!==!!item.pinned],null,['关闭标签',()=>close(id)],['关闭其他标签',()=>closeGroup('others',id),!items.some(x=>x.id!==id&&!x.pinned)],['关闭右侧标签',()=>closeGroup('right',id),!items.slice(at+1).some(x=>!x.pinned)],['关闭所有未固定标签',()=>closeGroup('all',id),!items.some(x=>!x.pinned)]];
  for(const action of actions){if(!action){const rule=document.createElement('hr');rule.setAttribute('role','separator');menu.append(rule);continue;}const [title,run,disabled]=action,button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=title;button.disabled=!!disabled;button.onclick=()=>{if(!allowed())return;hideMenu();run();focusEditor();};menu.append(button);}
  document.body.append(menu);const rect=menu.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(point.x,innerWidth-rect.width-8))+'px';menu.style.top=Math.max(8,Math.min(point.y,innerHeight-rect.height-8))+'px';menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
  menu.onkeydown=event=>{const buttons=[...menu.querySelectorAll('button:not(:disabled)')],index=buttons.indexOf(document.activeElement);if(event.key==='Escape'){event.preventDefault();event.stopPropagation();hideMenu(true);}else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length;buttons[next]?.focus();}};
 }
 function create(id){
  const row=document.createElement('div');row.className='document-tab';row.dataset.tab=id;row.draggable=true;
  const tab=document.createElement('button');tab.type='button';tab.setAttribute('role','tab');const pinMark=document.createElement('span');pinMark.className='tab-pin';pinMark.setAttribute('aria-label','已固定');pinMark.title='已固定；批量关闭时保留';pinMark.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/></svg>';const name=document.createElement('span');name.className='tab-name';const dot=document.createElement('span');dot.className='tab-dirty';tab.append(pinMark,name,dot);
  const x=document.createElement('button');x.type='button';x.className='tab-close';x.textContent='×';x.title='关闭标签 · ⌘W';row.append(tab,x);
  const nodes={row,tab,pinMark,name,dot,x,path:''};
  row.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')queuePath(nodes);});
  row.addEventListener('pointerleave',()=>{if(tooltipTab===nodes)hidePath();});
  row.addEventListener('pointerdown',hidePath);
  tab.addEventListener('focus',()=>{if(tab.matches(':focus-visible'))queuePath(nodes);});
  tab.addEventListener('blur',()=>{if(tooltipTab===nodes)hidePath();});
  tab.onclick=()=>{if(allowed())select(id);};tab.ondblclick=()=>{if(allowed()&&row.classList.contains('preview'))keepPreview(id);};x.onclick=()=>{if(allowed())close(id);};
  tab.onkeydown=event=>{if(!allowed()||event.isComposing)return;const at=items.findIndex(item=>item.id===id);if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){event.preventDefault();const rect=row.getBoundingClientRect();showMenu(id,{x:rect.left,y:rect.bottom});}else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();if(event.altKey&&event.shiftKey)move(id,event.key==='ArrowRight'?1:-1);else{keyboardTarget=items[(at+(event.key==='ArrowRight'?1:items.length-1))%items.length].id;select(keyboardTarget);}}};
  row.oncontextmenu=event=>{event.preventDefault();showMenu(id,{x:event.clientX,y:event.clientY});};
  row.ondragstart=event=>{if(!allowed()){event.preventDefault();return;}hidePath();hideMenu();dragging=id;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-mokune-tab',id);row.classList.add('dragging');};row.ondragend=endDrag;
  row.ondragover=event=>{const source=items.find(item=>item.id===dragging),target=items.find(item=>item.id===id);if(!source||!target||source.id===id||!!source.pinned!==!!target.pinned)return;event.preventDefault();event.stopPropagation();root.querySelectorAll('.tab-drop-before,.tab-drop-after').forEach(node=>node.classList.remove('tab-drop-before','tab-drop-after'));const rect=row.getBoundingClientRect();row.classList.add(event.clientX>rect.left+rect.width/2?'tab-drop-after':'tab-drop-before');};
  row.ondragleave=()=>row.classList.remove('tab-drop-before','tab-drop-after');row.ondrop=event=>{if(!dragging)return;event.preventDefault();event.stopPropagation();const rect=row.getBoundingClientRect(),ids=moveTabOrder(items,dragging,id,event.clientX>rect.left+rect.width/2);endDrag();ordered(ids);};
  return nodes;
 }
 function render(next,active,reopenAvailable=false,historyAvailable=false){
  const layoutChanged=activeID!==active||items.length!==next.length||next.some((tab,i)=>['id','name','pinned','dirty','preview'].some(key=>tab[key]!==items[i]?.[key]));
  const scroll=strip.scrollLeft;
  items=next;activeID=active;canReopen=!!reopenAvailable;hasHistory=!!historyAvailable;
  const ids=new Set(next.map(item=>item.id));
  for(const [id,nodes] of rows){if(!ids.has(id)){if(tooltipTab===nodes)hidePath();nodes.row.remove();rows.delete(id);if(menu?.dataset.tab===id)hideMenu();}}
  for(let i=0;i<next.length;i++){
   const item=next[i];let nodes=rows.get(item.id);if(!nodes){nodes=create(item.id);rows.set(item.id,nodes);}
   const {row,tab,pinMark,name,dot,x}=nodes,path=item.path||item.missingSessionPath||'';
   if(nodes.path!==path){if(tooltipTab===nodes)hidePath();nodes.path=path;}
   row.classList.toggle('active',item.id===active);row.classList.toggle('pinned',!!item.pinned);row.classList.toggle('preview',!!item.preview);
   tab.setAttribute('aria-selected',String(item.id===active));tab.tabIndex=item.id===active?0:-1;
   const description=[item.preview?'临时预览，双击保留':'',path].filter(Boolean).join(' · ');
   if(description)tab.setAttribute('aria-description',description);else tab.removeAttribute('aria-description');
   if(name.textContent!==item.name)name.textContent=item.name;
   pinMark.hidden=!item.pinned;dot.textContent=item.dirty?'•':'';dot.setAttribute('aria-label',item.dirty?'未保存':'已保存');x.setAttribute('aria-label','关闭 '+item.name);tab.disabled=busy;x.disabled=busy;
   if(strip.children[i]!==row)strip.insertBefore(row,strip.children[i]||null);
  }
  history.hidden=!canReopen;browse.hidden=!hasHistory;restore.disabled=busy;browse.disabled=busy;root.hidden=!next.length;strip.scrollLeft=scroll;
  if(layoutChanged)revealActive();
  if(keyboardTarget===active){rows.get(active)?.tab.focus({preventScroll:true});keyboardTarget=null;}
 }
 root.addEventListener('dragover',event=>{if(dragging&&allowed())event.preventDefault();});root.addEventListener('drop',event=>{if(!dragging||!allowed())return;event.preventDefault();const ids=moveTabOrder(items,dragging);endDrag();ordered(ids);});
 strip.addEventListener('scroll',hidePath,{passive:true});
 document.addEventListener('pointerdown',event=>{if(menu&&!menu.contains(event.target))hideMenu();});window.addEventListener('blur',()=>{hidePath();hideMenu();endDrag();});
 return {render,setBusy(value){busy=!!value;if(busy){hidePath();hideMenu();endDrag();}for(const nodes of rows.values()){nodes.tab.disabled=busy;nodes.x.disabled=busy;}restore.disabled=busy;browse.disabled=busy;root.setAttribute('aria-busy',String(busy));}};
}
