import {restoreEditorFocus} from './editor-focus.js';
import {createInputHistory} from './input-history.mjs';
export function createUtilityPanel({getView,isComposing,canOpen=()=>true,onComposition=()=>{},onError=()=>{}}){
 const dialog=document.createElement('dialog');dialog.id='utility-panel';dialog.innerHTML='<form method="dialog" class="utility-header"><label id="utility-title" for="utility-input"></label><button type="button" id="utility-close" aria-label="关闭面板">×</button></form><input id="utility-input" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="utility-results"><div id="utility-status" role="status" aria-live="polite"></div><div id="utility-results" role="listbox" aria-labelledby="utility-title"></div><footer><span>↑↓ 选择 · Enter 确认 · Esc 返回</span><nav data-utility-pages aria-label="快速打开分页" hidden><button type="button" data-utility-prev aria-label="上一页文稿">‹</button><span data-utility-page aria-hidden="true"></span><span data-utility-page-status class="sr-only" role="status"></span><button type="button" data-utility-next aria-label="下一页文稿">›</button></nav><button type="button" data-utility-help hidden>操作指南</button></footer>';
 dialog.setAttribute('aria-labelledby','utility-title');document.body.append(dialog);
 const input=dialog.querySelector('input'),results=dialog.querySelector('#utility-results'),status=dialog.querySelector('#utility-status'),help=dialog.querySelector('[data-utility-help]');let config,items=[],active=-1,generation=0,timer,compositionTimer,compositionGeneration=0,panelComposing=false,pendingChoose=false,searching=false;
 const inputHistory=createInputHistory(input);
 const paging=dialog.querySelector('[data-utility-pages]');
 const previewHint=document.createElement('span');previewHint.textContent='⌥Enter 预览';previewHint.hidden=true;dialog.querySelector('footer').insertBefore(previewHint,paging);
 const previous=paging.querySelector('[data-utility-prev]'),next=paging.querySelector('[data-utility-next]');
 let matches=[],page=0;
 const pageViews=new Map();
 const pageCount=()=>config.pageSize?Math.ceil(matches.length/config.pageSize):1;
 function changePage(index,edge){
  if(searching||panelComposing||index<0||index>=pageCount())return;
  pageViews.set(page,{active,scrollTop:results.scrollTop});
  page=index;
  const saved=pageViews.get(page);
  const initial=edge==='end'?config.pageSize-1:edge==='start'?0:saved?.active??0;
  renderPage(initial,edge?0:saved?.scrollTop??0);
  input.focus({preventScroll:true});
 }
 previous.onclick=()=>changePage(page-1);
 next.onclick=()=>changePage(page+1);
 function busy(value){searching=value;results.setAttribute('aria-busy',String(value));input.removeAttribute('aria-activedescendant');}
 function close(focus='editor'){
  if(panelComposing)return false;
  const anchor=config?.anchor;
  pendingChoose=false;
  busy(false);
  generation++;
  clearTimeout(timer);
  dialog.close();
  matches=[];
  items=[];
  pageViews.clear();
  config=null;
  results.replaceChildren();
  input.setAttribute('aria-expanded','false');
  anchor?.setAttribute('aria-expanded','false');
  if(focus==='anchor'&&anchor?.isConnected)anchor.focus({preventScroll:true});
  else if(focus)restoreEditorFocus(getView());
  return true;
 }
 function positionAnchor(){
  const anchor=config?.anchor;
  if(!dialog.open||!anchor)return;
  const box=anchor.getBoundingClientRect();
  const visible=anchor.closest('.cm-scroller')?.getBoundingClientRect();
  if(!anchor.isConnected||!box.width||visible&&(box.bottom<=visible.top||box.top>=visible.bottom)){
   close(false);
   return;
  }
  const edge=8,gap=5,desiredHeight=300;
  const below=innerHeight-box.bottom-gap-edge,above=box.top-gap-edge;
  const flip=below<desiredHeight&&above>below;
  dialog.style.maxHeight=Math.min(desiredHeight,Math.max(0,flip?above:below))+'px';
  dialog.style.left=Math.max(edge,Math.min(box.right-dialog.offsetWidth,innerWidth-dialog.offsetWidth-edge))+'px';
  dialog.style.top=flip?'auto':Math.max(edge,box.bottom+gap)+'px';
  dialog.style.bottom=flip?Math.max(edge,innerHeight-box.top+gap)+'px':'auto';
 }
 function select(index){
  results.children[active]?.setAttribute('aria-selected','false');
  active=index;
  const row=results.children[active];
  if(!row){input.removeAttribute('aria-activedescendant');return;}
  row.setAttribute('aria-selected','true');
  input.setAttribute('aria-activedescendant',row.id);
  const a=row.getBoundingClientRect(),b=results.getBoundingClientRect();
  if(a.top<b.top)results.scrollTop+=a.top-b.top;
  else if(a.bottom>b.bottom)results.scrollTop+=a.bottom-b.bottom;
 }
 function choose(index,preview=false){if(panelComposing||isComposing(getView())||!items[index]||searching)return;const chosen=items[index],reason=config.unavailable?config.unavailable(chosen):chosen.disabledReason;if(reason){status.textContent=reason;return;}const callback=preview?config.preview:config.choose;if(callback&&close())try{Promise.resolve(callback(chosen)).catch(onError);}catch(error){onError(error);}}
 function renderPage(initial=0,scrollTop=0){
  const size=config.pageSize;
  items=size?matches.slice(page*size,(page+1)*size):matches;
  paging.hidden=pageCount()<=1;
  previous.disabled=page===0;
  next.disabled=page>=pageCount()-1;
  if(!paging.hidden){
   paging.querySelector('[data-utility-page]').textContent=`${page+1} / ${pageCount()}`;
   paging.querySelector('[data-utility-page-status]').textContent=`第 ${page+1} 页，共 ${pageCount()} 页`;
  }
  results.replaceChildren();
  items.forEach((entry,index)=>{
   const item=config.present?.(entry)??entry;
   const row=document.createElement('button');
   row.type='button';
   row.id='utility-option-'+index;
   row.className='utility-result';
   row.setAttribute('role','option');
   row.setAttribute('aria-selected','false');
   row.tabIndex=-1;
   const title=document.createElement('strong'),detail=document.createElement('span');
   title.textContent=item.title||item.name;
   if(item.path)row.title=item.path;
   detail.textContent=item.disabledReason||(config.commandMode?`${item.recent?'最近使用 · ':''}${item.group} · ${item.description}`:item.detail||item.path||'');
   if(config.commandMode){
    const heading=document.createElement('div'),kbd=document.createElement('kbd');
    heading.className='utility-result-heading';
    kbd.textContent=item.shortcut;
    heading.append(title,kbd);
    row.append(heading,detail);
   }else if(item.badge){
    const heading=document.createElement('div'),badge=document.createElement('span');
    heading.className='utility-result-heading';badge.className='utility-result-badge';badge.textContent=item.badge;
    heading.append(title,badge);row.append(heading,detail);
   }else row.append(title,detail);
   if(item.disabledReason){
    row.setAttribute('aria-disabled','true');
    row.setAttribute('aria-label',[title.textContent,item.shortcut].filter(Boolean).join('，'));
    detail.id=row.id+'-reason';
    row.setAttribute('aria-describedby',detail.id);
   }
   row.onclick=()=>choose(index);
   row.onpointermove=()=>{if(active!==index)select(index);};
   results.append(row);
  });
  results.scrollTop=scrollTop;
  select(Math.min(initial,items.length-1));
 }
 async function update(preserveSelection=false){
  if(panelComposing||!dialog.open)return;
  const selectedID=preserveSelection?items[active]?.id:undefined;
  const scrollTop=preserveSelection?results.scrollTop:0;
  const ticket=++generation,current=config;
  busy(true);
  status.textContent='正在查找…';
  try{
   const response=await current.search(input.value);
   if(ticket!==generation||!dialog.open||panelComposing)return;
   busy(false);
   matches=(Array.isArray(response)?response:response.items)||[];
   const message=Array.isArray(response)?'':response.message;
   status.textContent=[current.pageSize&&matches.length?`${matches.length} 份文稿`:'',message||(!matches.length?'没有匹配项':'')].filter(Boolean).join(' · ');
   page=0;
   pageViews.clear();
   const index=selectedID?matches.findIndex(item=>item.id===selectedID):-1;
   renderPage(Math.max(0,index),index<0?0:scrollTop);
   if(pendingChoose){pendingChoose=false;choose(0);}
  }catch(error){
   if(ticket!==generation||!dialog.open)return;
   busy(false);
   pendingChoose=false;
   results.replaceChildren();
   matches=[];
   items=[];
   active=-1;
   paging.hidden=true;
   status.textContent=error.message;
  }
 }
 function schedule(){clearTimeout(timer);generation++;items=[];paging.hidden=true;pendingChoose=false;busy(true);results.replaceChildren();status.textContent=panelComposing?'输入完成后查找':'正在查找…';if(!panelComposing)timer=setTimeout(update,config?.debounce??100);}
 input.maxLength=200;input.addEventListener('compositionstart',()=>{clearTimeout(compositionTimer);compositionGeneration++;panelComposing=true;onComposition(true);schedule();});input.addEventListener('compositionend',()=>{const epoch=compositionGeneration;clearTimeout(compositionTimer);compositionTimer=setTimeout(()=>{if(epoch!==compositionGeneration)return;panelComposing=false;onComposition(false);schedule();},40);});
 input.addEventListener('input',schedule);
 input.addEventListener('keydown',event=>{
  if(panelComposing||event.isComposing||event.keyCode===229)return;
  if(!event.metaKey&&!event.ctrlKey&&!event.altKey){
   if(config?.pageSize&&['PageUp','PageDown'].includes(event.key)){
    event.preventDefault();
    changePage(page+(event.key==='PageDown'?1:-1));
   }else if(['ArrowDown','ArrowUp'].includes(event.key)){
    event.preventDefault();
    if(items.length){
     const forward=event.key==='ArrowDown';
     if(forward&&active===items.length-1&&page<pageCount()-1)changePage(page+1,'start');
     else if(!forward&&active===0&&page>0)changePage(page-1,'end');
     else select((active+(forward?1:items.length-1))%items.length);
    }
   }
  }
  if(event.key==='Enter'){
   event.preventDefault();
   if(event.metaKey||event.ctrlKey||event.shiftKey)return;
   if(event.altKey){choose(active,true);return;}
   if(searching)pendingChoose=true;
   else choose(active);
  }
 });
 dialog.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!config?.anchor||panelComposing||event.isComposing||event.keyCode===229)return;
  event.preventDefault();
  event.stopPropagation();
  close('anchor');
 });
 dialog.addEventListener('pointerdown',event=>{if(panelComposing&&event.target.closest('button'))event.preventDefault();});
 dialog.querySelector('#utility-close').onclick=()=>close(config?.anchor?'anchor':'editor');dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)close();}});help.onclick=()=>{const query=input.value,callback=config.help;if(close())callback?.(query);};
 document.addEventListener('pointerdown',event=>{
  const anchor=config?.anchor;
  if(dialog.open&&anchor&&!dialog.contains(event.target)&&!anchor.contains(event.target))close(false);
 },true);
 document.addEventListener('focusin',event=>{
  const anchor=config?.anchor;
  if(dialog.open&&anchor&&!dialog.contains(event.target)&&!anchor.contains(event.target))close(false);
 });
 window.addEventListener('resize',positionAnchor);
 window.addEventListener('scroll',event=>{if(!(event.target instanceof Node)||!dialog.contains(event.target))positionAnchor();},true);
 return {
  isOpen:()=>dialog.open,
  action(name){if(dialog.open&&!panelComposing&&document.activeElement===input)inputHistory.command(name);},
  refresh(){if(dialog.open&&config?.commandMode&&!panelComposing)update(true);},
  open(options){
   if(!getView()||isComposing(getView())||panelComposing||!canOpen()||document.querySelector('dialog[open]')&&!dialog.open)return;
   if(dialog.open&&options.anchor&&config?.anchor===options.anchor){close('anchor');return;}
   if(dialog.open&&config?.anchor!==options.anchor)close(false);
   generation++;
   clearTimeout(timer);
   items=[];
   paging.hidden=true;
   pendingChoose=false;
   config=options;
   dialog.toggleAttribute('data-anchored',!!options.anchor);
   dialog.removeAttribute('style');
   dialog.querySelector('label').textContent=options.title;
   input.value=options.value||'';
   input.placeholder=options.placeholder||'';
   input.disabled=false;
   help.hidden=!options.help;
   previewHint.hidden=!options.preview;
   results.replaceChildren();
   if(!dialog.open){
    if(options.anchor)dialog.show();
    else dialog.showModal();
   }
   if(options.anchor){
    options.anchor.setAttribute('aria-expanded','true');
    positionAnchor();
    if(!dialog.open)return;
   }
   input.setAttribute('aria-expanded','true');
   input.focus({preventScroll:!!options.anchor});
   input.select();
   inputHistory.reset();
   update();
  },
  close
 };
}
