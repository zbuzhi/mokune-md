import {migrateLegacyKeybindings,createKeybindingDefinitions,normalizeBinding,bindingFromEvent,formatBinding,validateKeybinding,sanitizeKeybindings,resolveKeybindings} from './keybindings-model.mjs';

export function createKeybindingSettings({catalog,settings,persist,request,send,native,isComposing,getView,onChange}){
 const definitions=createKeybindingDefinitions(catalog);
 const commandByID=new Map(catalog.map(command=>[command.id,command]));
 const root=document.createElement('details');
 root.id='keybinding-settings';
 root.className='keybinding-settings';
 root.innerHTML='<summary>自定义快捷键 <span data-custom-count></span></summary><p>点击组合键修改。⌘⇧F、撤销/重做、系统编辑键及兼容入口保留。</p><input type="search" aria-label="筛选快捷键" placeholder="搜索操作或组合键…" autocomplete="off" spellcheck="false" maxlength="100"><p class="keybinding-status" role="status"></p><button class="keybinding-conflict" type="button" data-conflict hidden></button><div class="keybinding-list"></div><button type="button" data-reset-all>恢复全部默认</button>';
 const filter=root.querySelector('input');
 const list=root.querySelector('.keybinding-list');
 const status=root.querySelector('[role=status]');
 const jump=root.querySelector('[data-conflict]');
 const customCount=root.querySelector('[data-custom-count]');
 const normalize=text=>text.normalize('NFKC').toLowerCase();
 let overrides=sanitizeKeybindings((settings.keybindingsVersion===3?settings.keybindings:migrateLegacyKeybindings(settings.keybindings,settings.keybindingsVersion)),definitions);
 let resolved=resolveKeybindings(overrides,definitions);
 let recording=false,draft=null,edited=false,saving=false,conflictOwner=null;
 settings.keybindings=overrides;
 settings.keybindingsVersion=3;

 function label(id){const binding=resolved.find(item=>item.id===id)?.binding;return binding?formatBinding(binding):'';}
 function rowFor(id){return list.querySelector(`[data-command="${CSS.escape(id)}"]`);}
 function feedback(message='',conflict){
  status.textContent=message;
  conflictOwner=conflict&&commandByID.has(conflict.id)?conflict.id:null;
  jump.hidden=!conflictOwner;
  jump.textContent=conflictOwner?`转到「${commandByID.get(conflictOwner).title}」`:'';
 }
 function stop(){if(recording)send('shortcutRecording',{active:false});recording=false;}
 function cancel(focus=false){
  const id=draft?.id;
  stop();draft=null;feedback();render();
  if(focus)(rowFor(id||'')?.querySelector('.keybinding-current')||filter).focus();
 }
 function startRecording(){
  if(saving||isComposing(getView()))return;
  recording=true;
  send('shortcutRecording',{active:true});
  feedback('按下包含 ⌘ 的组合键；Esc 取消。');
  render();
  rowFor(draft.id)?.querySelector('[data-recorder]')?.focus();
 }
 function action(name,text,onclick,{disabled=false,label}={}){
  const button=document.createElement('button');
  button.type='button';
  button.dataset.bindingAction=name;
  button.textContent=text;
  button.disabled=disabled;
  if(label)button.setAttribute('aria-label',label);
  button.onclick=onclick;
  return button;
 }
 function render(){
  const query=normalize(filter.value.trim()),focused=document.activeElement;
  const focusID=focused.closest('[data-command]')?.dataset.command;
  const focusAction=focused.dataset.bindingAction;
  const previousScroll=list.scrollTop;
  list.replaceChildren();
  const custom=Object.keys(overrides).length;
  customCount.textContent=custom?`${custom} 项已修改`:'';
  for(const item of resolved){
   const command=commandByID.get(item.id),key=item.binding?formatBinding(item.binding):'';
   if(query&&!normalize([item.title,item.group,command?.aliases,key].join(' ')).includes(query))continue;
   const row=document.createElement('div'),title=document.createElement('span');
   row.className='keybinding-row';
   row.dataset.command=item.id;
   row.tabIndex=-1;
   row.setAttribute('role','group');
   row.setAttribute('aria-label',item.title);
   title.className='keybinding-title';
   title.textContent=item.title;
   const current=action('current',key||'未分配',()=>{
    if(isComposing(getView())||saving)return;
    stop();draft={id:item.id,binding:item.binding,error:''};startRecording();
   },{disabled:!!item.locked||saving,label:`修改${item.title}快捷键`});
   current.className='keybinding-current';
   current.title=item.locked?item.lockReason:'录制新的组合键';
   row.append(title,current);
   if(Object.hasOwn(overrides,item.id)){
    const reset=action('reset','恢复',()=>apply(item.id,undefined),{disabled:saving,label:`恢复${item.title}默认快捷键`});
    reset.className='keybinding-reset';row.append(reset);
   }
   if(draft?.id===item.id){
    const editor=document.createElement('div');
    editor.className='keybinding-editor';
    const record=action('record',recording?'请按组合键…':draft.binding?formatBinding(draft.binding):'不分配快捷键',startRecording,{label:'录制快捷键',disabled:saving});
    record.dataset.recorder='';
    const save=action('save','保存',()=>apply(item.id,draft.binding),{disabled:recording||!!draft.error||saving});
    save.dataset.saveBinding='';
    const disable=action('disable','停用',()=>{
     stop();draft.binding=null;draft.error='';feedback('停用仅移除该操作的主快捷键，菜单仍可使用。');render();
    },{disabled:saving});
    editor.append(record,save,disable,action('discard','取消',()=>cancel(true)));
    row.append(editor);
   }
   list.append(row);
  }
  if(!list.children.length){
   const empty=document.createElement('p');empty.textContent='没有匹配的操作';list.append(empty);
  }
  list.scrollTop=previousScroll;
  if(focusID){
   const row=rowFor(focusID);
   const control=focusAction&&row?.querySelector(`[data-binding-action="${focusAction}"]:not(:disabled)`);
   (control||row?.querySelector('.keybinding-current:not(:disabled)')||row)?.focus({preventScroll:true});
  }
 }
 async function commit(next,id){
  edited=true;saving=true;stop();render();feedback('正在保存快捷键…');
  try{
   if(native){
    const response=await request('setKeybindings',{overrides:next});
    next=sanitizeKeybindings(response.overrides??next,definitions);
   }
   overrides=next;settings.keybindings=overrides;resolved=resolveKeybindings(overrides,definitions);
   persist();draft=null;feedback('快捷键已更新');onChange?.();
  }catch(error){feedback(error.message);}
  finally{
   const restoreRow=id&&document.activeElement===rowFor(id);
   saving=false;render();
   if(restoreRow)rowFor(id)?.querySelector('.keybinding-current')?.focus();
  }
 }
 function apply(id,value){
  if(saving||isComposing(getView()))return;
  const next={...overrides};
  if(value===undefined)delete next[id];else next[id]=value;
  const candidate=value===undefined?definitions.find(item=>item.id===id)?.defaultBinding:value;
  const check=validateKeybinding(id,candidate,overrides,definitions);
  if(!check.ok){feedback(check.error,check.conflict);if(!jump.hidden)jump.focus();return;}
  commit(next,id);
 }
 function endRecording(){
  stop();feedback('录制已停止；可重新录制或取消。');
  const recorder=list.querySelector('[data-recorder]');
  if(recorder)recorder.textContent=draft.binding?formatBinding(draft.binding):'不分配快捷键';
  const save=list.querySelector('[data-save-binding]');
  if(save)save.disabled=!!draft?.error||saving;
 }
 function capture(event){
  if(!recording||!draft||event.isComposing||event.keyCode===229)return false;
  if(event.key==='Tab'&&!event.metaKey&&!event.altKey&&!event.ctrlKey){endRecording();return false;}
  if(event.key==='Escape'){event.preventDefault?.();event.stopPropagation?.();cancel(true);return true;}
  if(['Meta','Shift','Control','Alt','CapsLock'].includes(event.key))return true;
  event.preventDefault?.();event.stopPropagation?.();
  const binding=bindingFromEvent(event);stop();
  const check=binding?validateKeybinding(draft.id,binding,overrides,definitions):{ok:false,error:'请使用包含 ⌘ 的组合键，避免影响文字和中文候选输入。'};
  draft.binding=binding;draft.error=check.ok?'':check.error;
  feedback(draft.error||'组合键可用，保存后生效。',check.conflict);
  render();
  if(!jump.hidden)jump.focus();
  else list.querySelector('[data-save-binding]:not(:disabled)')?.focus();
  return true;
 }
 jump.onclick=()=>{
  const id=conflictOwner;
  if(!id||isComposing(getView()))return;
  filter.value='';
  render();
  const row=rowFor(id);
  (row?.querySelector('.keybinding-current:not(:disabled)')||row)?.focus();
 };
 root.addEventListener('pointerdown',event=>{
  if(recording&&event.target.closest('.keybinding-editor')&&!event.target.closest('[data-recorder]'))endRecording();
 });
 root.addEventListener('focusout',()=>queueMicrotask(()=>{
  if(!recording||document.activeElement?.matches('[data-recorder]'))return;
  if(document.activeElement?.closest('.keybinding-editor'))endRecording();
  else cancel();
 }));
 root.addEventListener('toggle',()=>{if(!root.open&&recording)cancel();});
 filter.addEventListener('input',event=>{if(!recording&&!event.isComposing)render();});
 filter.addEventListener('compositionend',render);
 root.querySelector('[data-reset-all]').onclick=()=>{if(!saving&&!isComposing(getView()))commit({});};
 document.addEventListener('keydown',event=>{if(recording)capture(event);},true);
 window.addEventListener('blur',()=>{if(recording)cancel();});
 render();
 return {
  root,definitions,label,normalizeBinding,bindings:()=>resolved,isRecording:()=>recording,capture,cancel,
  refresh:render,close:()=>cancel(),
  focusFilter(){root.open=true;filter.value='';render();filter.focus();},
  state(value){
   if(edited)return;
   overrides=sanitizeKeybindings(value,definitions);
   settings.keybindings=overrides;resolved=resolveKeybindings(overrides,definitions);
   persist();render();onChange?.();
  }
 };
}
