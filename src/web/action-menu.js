import {restoreEditorFocus} from './editor-focus.js';

export function createActionMenu({button,getCommands,run,getView,canOpen}){
 const root=document.createElement('div');
 root.id='common-actions';
 root.className='common-actions';
 root.setAttribute('role','menu');
 root.setAttribute('aria-label','常用操作');
 root.hidden=true;
 document.body.append(root);
 button.setAttribute('aria-haspopup','menu');
 button.setAttribute('aria-controls',root.id);
 button.setAttribute('aria-expanded','false');

 const groups=[['new','open','openFolder','save','saveAs'],['export','exportPDF','exportHTML'],['commands','preferences','help']];
 let prefix='',lastTyped=0;
 function close(focus=false){
  root.hidden=true;
  button.setAttribute('aria-expanded','false');
  if(focus)button.focus({preventScroll:true});
 }
 function position(){
  const anchor=button.getBoundingClientRect();
  const scale=root.getBoundingClientRect().width/root.offsetWidth||1;
  const edge=10,gap=6,top=anchor.top/scale,bottom=anchor.bottom/scale;
  const viewportHeight=innerHeight/scale;
  // Measure the full menu so resizing can give it back previously clipped space.
  const desired=root.scrollHeight+(root.offsetHeight-root.clientHeight);
  const below=viewportHeight-bottom-gap-edge,above=top-gap-edge;
  const flip=below<desired&&above>below;
  const maxRight=innerWidth/scale-root.offsetWidth-edge;
  root.style.right=Math.max(edge,Math.min(maxRight,(innerWidth-anchor.right)/scale))+'px';
  root.style.maxHeight=Math.max(0,flip?above:below)+'px';
  root.style.top=flip?'auto':bottom+gap+'px';
  root.style.bottom=flip?viewportHeight-top+gap+'px':'auto';
 }
 function availability(item,command){
  item.title=command.disabledReason||command.description;
  if(command.disabledReason){
   item.setAttribute('aria-disabled','true');
   item.setAttribute('aria-description',command.disabledReason);
   item.lastElementChild.textContent=command.disabledReason;
  }else{
   item.removeAttribute('aria-disabled');
   item.removeAttribute('aria-description');
   item.lastElementChild.textContent='';
  }
 }
 function open(fromEnd=false){
  if(!canOpen())return;
  prefix='';
  const byID=new Map(getCommands().map(command=>[command.id,command]));
  root.replaceChildren();
  for(const [index,ids] of groups.entries()){
   if(index){
    const separator=document.createElement('div');
    separator.setAttribute('role','separator');
    root.append(separator);
   }
   for(const id of ids){
    const command=byID.get(id);
    if(!command)continue;
    const item=document.createElement('button'),title=document.createElement('span'),key=document.createElement('kbd');
    item.type='button';
    item.setAttribute('role','menuitem');
    item.tabIndex=-1;
   item.addEventListener('focus',()=>{
    const previous=root.querySelector('[tabindex="0"]');
    if(previous&&previous!==item)previous.tabIndex=-1;
    item.tabIndex=0;
   });
    item.dataset.command=id;
    title.textContent=command.title;
    key.textContent=command.shortcut;
    const reason=document.createElement('span');
   reason.id='common-action-reason-'+id;
   reason.className='sr-only';
   item.setAttribute('aria-describedby',reason.id);
   item.setAttribute('aria-label',[command.title,command.shortcut].filter(Boolean).join('，'));
   item.append(title,key,reason);
    availability(item,command);
    item.onclick=()=>{
     if(!canOpen())return;
     const current=getCommands().find(candidate=>candidate.id===id);
     if(!current)return;
     availability(item,current);
     if(current.disabledReason)return;
     close();
     restoreEditorFocus(getView());
     run(id);
    };
    root.append(item);
   }
  }
  root.hidden=false;
  button.setAttribute('aria-expanded','true');
  position();
  root.querySelector(fromEnd?'button:last-child':'button')?.focus();
 }
 button.onclick=()=>root.hidden?open():close(true);
 button.addEventListener('keydown',event=>{
  if(event.isComposing||event.keyCode===229)return;
  if(['ArrowDown','ArrowUp'].includes(event.key)){
   event.preventDefault();
   open(event.key==='ArrowUp');
  }
 });
 root.addEventListener('keydown',event=>{
  if(event.isComposing||event.keyCode===229)return;
  if(event.key==='Escape'){
   event.preventDefault();
   event.stopPropagation();
   close(true);
   return;
  }
  if(event.key==='Tab'){
   // Resume normal tab order from the trigger, in either direction.
   close(true);
   return;
  }
  const items=[...root.querySelectorAll('button')],at=items.indexOf(document.activeElement);
  let target;
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
   target=items[event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowDown'?1:items.length-1))%items.length];
  }else if(event.key.length===1&&event.key!==' '&&!event.metaKey&&!event.ctrlKey&&!event.altKey){
   const now=Date.now(),letter=event.key.normalize('NFC').toLocaleLowerCase();
   prefix=now-lastTyped<700&&prefix!==letter?prefix+letter:letter;
   lastTyped=now;
   target=[...items.slice(at+1),...items.slice(0,at+1)]
    .find(item=>item.firstElementChild.textContent.normalize('NFC').toLocaleLowerCase().startsWith(prefix));
  }
  if(target){event.preventDefault();target.focus();}
 });
 document.addEventListener('pointerdown',event=>{if(!root.hidden&&!root.contains(event.target)&&!button.contains(event.target))close();},true);
 document.addEventListener('focusin',event=>{if(!root.hidden&&!root.contains(event.target)&&event.target!==button)close();});
 window.addEventListener('resize',()=>{if(!root.hidden)position();});
 window.addEventListener('blur',()=>close());
 return {close};
}
