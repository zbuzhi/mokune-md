import {StateEffect} from '@codemirror/state';
import {Decoration,ViewPlugin} from '@codemirror/view';
import {syntaxTree} from '@codemirror/language';
import {isolateHistory} from '@codemirror/commands';
import {setComposing} from './composition.js';
import {restoreEditorFocus} from './editor-focus.js';
import {scientificPreview} from './scientific-preview.js';
import {spellingCandidates} from './spelling-model.mjs';

// Spell checking decorates existing source and never enables WebKit autocorrect.
export function createSpelling({getView,isComposing,getSettings,request,onError=()=>{}}){
 const publish=StateEffect.define(),refreshEffect=StateEffect.define(),clearEffect=StateEffect.define();
 const instances=new Set(),ignored=new Set(),cache=new Map(),texts=new WeakMap();
 const menu=document.createElement('div');menu.className='spelling-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','拼写建议');menu.hidden=true;document.body.append(menu);
 let menuState=null,menuGeneration=0,lastError='';
 const settings=()=>{const value=getSettings()||{};return {enabled:value.spellCheck===true,language:typeof value.spellLanguage==='string'?value.spellLanguage:'en_US'};};
 const key=(language,word)=>language+'\0'+word;
 const ignoreKey=word=>word.toLocaleLowerCase('en-US');
 function cacheSet(language,word,value){const id=key(language,word);cache.delete(id);cache.set(id,value);while(cache.size>1000)cache.delete(cache.keys().next().value);}
 function closeMenu(focus=false){const owner=menuState?.owner;menuState=null;menuGeneration++;menu.hidden=true;menu.replaceChildren();if(focus&&owner===getView()&&!isComposing(owner))restoreEditorFocus(owner);}
 function current(snapshot){const configured=settings();return !!snapshot&&snapshot.owner===getView()&&snapshot.owner.dom.isConnected&&snapshot.owner.state.doc===snapshot.doc&&configured.enabled&&configured.language===snapshot.language&&!isComposing(snapshot.owner)&&snapshot.owner.state.sliceDoc(snapshot.from,snapshot.to)===snapshot.word;}
 function positionMenu(snapshot){
  const rect=menu.getBoundingClientRect(),x=Math.max(8,Math.min(snapshot.x,innerWidth-rect.width-8)),y=Math.max(8,Math.min(snapshot.y,innerHeight-rect.height-8));menu.style.left=x+'px';menu.style.top=y+'px';
 }
 function renderMenu(snapshot,loading=false){
  if(menuState!==snapshot||!current(snapshot)){closeMenu();return;}
  menu.replaceChildren();const title=document.createElement('div');title.className='spelling-menu-title';title.textContent=snapshot.word;menu.append(title);
  const readOnly=snapshot.owner.state.readOnly;
  const suggestions=snapshot.suggestions.filter(value=>typeof value==='string'&&value.length>0&&value.length<=100&&value!==snapshot.word&&!/[\r\n\0]/.test(value)).slice(0,5);
  const description=document.createElement('p');description.className='spelling-menu-note';description.textContent=loading?'正在查找建议…':readOnly?'只读模式，退出后可应用建议。':suggestions.length?'选择建议，或忽略这个词。':'暂无建议，可忽略这个词。';menu.append(description);
  for(const suggestion of suggestions){const button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=suggestion;button.disabled=readOnly;button.onclick=()=>{
   if(!current(snapshot)||snapshot.owner.state.readOnly)return;
   const owner=snapshot.owner;closeMenu();owner.dispatch({changes:{from:snapshot.from,to:snapshot.to,insert:suggestion},selection:{anchor:snapshot.from,head:snapshot.from+suggestion.length},annotations:isolateHistory.of('full')});restoreEditorFocus(owner);
  };menu.append(button);}
  const separator=document.createElement('div');separator.setAttribute('role','separator');menu.append(separator);
  const ignore=document.createElement('button');ignore.type='button';ignore.setAttribute('role','menuitem');ignore.className='spelling-menu-ignore';ignore.textContent='本次忽略此词';ignore.onclick=()=>{if(!current(snapshot))return;ignored.add(ignoreKey(snapshot.word));closeMenu(true);for(const instance of instances)instance.refresh(0);};menu.append(ignore);
  menu.hidden=false;positionMenu(snapshot);
 }
 async function openMenu(owner,match,event){
  if(!settings().enabled||owner!==getView()||isComposing(owner)||document.querySelector('dialog[open]'))return false;
  const configured=settings();if(owner.state.sliceDoc(match.from,match.to)!==match.word)return false;
  closeMenu();const coords=owner.coordsAtPos(match.from),hasPoint=event.clientX>0||event.clientY>0;
  const snapshot={owner,doc:owner.state.doc,language:configured.language,...match,x:hasPoint?event.clientX:(coords?.left||8),y:hasPoint?event.clientY:(coords?.bottom||8)};menuState=snapshot;
  renderMenu(snapshot,match.suggestionsPending===true);const ticket=menuGeneration;
  if(match.suggestionsPending){
   try{const response=await request({words:[match.word],language:configured.language});if(menuState!==snapshot||ticket!==menuGeneration||!current(snapshot))return;
    const item=response.items?.find(item=>item.word===match.word);snapshot.suggestions=Array.isArray(item?.suggestions)?item.suggestions:[];snapshot.suggestionsPending=false;cacheSet(configured.language,match.word,{suggestions:snapshot.suggestions,suggestionsPending:false});renderMenu(snapshot);
   }catch{if(menuState===snapshot&&current(snapshot))renderMenu(snapshot);}
  }
  if(menuState===snapshot&&current(snapshot))menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});return true;
 }
 menu.addEventListener('keydown',event=>{
  if(event.isComposing||getView()&&isComposing(getView()))return;
  const buttons=[...menu.querySelectorAll('button:not(:disabled)')],at=buttons.indexOf(document.activeElement);
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(at+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();}
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeMenu(true);}if(event.key==='Tab'){event.preventDefault();closeMenu(true);}
 });
 document.addEventListener('pointerdown',event=>{if(menuState&&!menu.contains(event.target))closeMenu();},true);
 document.addEventListener('compositionstart',()=>closeMenu(),true);window.addEventListener('blur',()=>closeMenu());window.addEventListener('resize',()=>closeMenu());
 class SpellingPlugin{
  constructor(view){this.view=view;this.decorations=Decoration.none;this.matches=[];this.generation=0;this.alive=true;this.waiting=false;instances.add(this);
   this.context=event=>this.openAt(event);
   this.keyboard=event=>{if(event.target.closest?.('.md-table-preview')||event.isComposing||event.keyCode===229||isComposing(view))return;if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){const match=this.matches.find(item=>item.from<=view.state.selection.main.head&&item.to>=view.state.selection.main.head);if(match){event.preventDefault();event.stopPropagation();openMenu(view,match,event);}}};
   view.dom.addEventListener('contextmenu',this.context,true);view.dom.addEventListener('keydown',this.keyboard,true);this.schedule(700);
  }
  invalidate(){this.generation++;clearTimeout(this.timer);}
  refresh(delay=0){if(!this.alive||!this.view.dom.isConnected)return;this.invalidate();const ticket=this.generation;queueMicrotask(()=>{if(this.alive&&ticket===this.generation&&this.view.dom.isConnected)this.view.dispatch({effects:refreshEffect.of(delay)});});}
  schedule(delay=700){clearTimeout(this.timer);if(!settings().enabled||isComposing(this.view))return;this.timer=setTimeout(()=>this.check(),delay);}
  openAt(event){if(event.target.closest?.('.md-table-preview')||isComposing(this.view)||!settings().enabled)return;const mark=event.target.closest?.('[data-spelling-from]'),position=mark?Number(mark.dataset.spellingFrom):event.clientX||event.clientY?this.view.posAtCoords({x:event.clientX,y:event.clientY}):this.view.state.selection.main.head;
   const match=this.matches.find(item=>mark?item.from===position:item.from<=position&&item.to>=position);if(!match)return;event.preventDefault();event.stopImmediatePropagation();openMenu(this.view,match,event);
  }
  update(update){
   const view=this.view,composing=isComposing(view),enabled=settings().enabled;
   if(composing){this.invalidate();this.waiting=true;this.decorations=this.decorations.map(update.changes);if(menuState?.owner===view)closeMenu();return;}
   const published=update.transactions.flatMap(transaction=>transaction.effects).find(effect=>effect.is(publish));
   if(published){const value=published.value;if(value.ticket===this.generation&&value.doc===view.state.doc&&value.language===settings().language&&enabled){this.matches=value.matches;this.decorations=Decoration.set(this.matches.map(item=>Decoration.mark({class:'spelling-error',attributes:{'data-spelling-from':String(item.from),title:'拼写可能有误：'+item.word+'；右键查看拼写建议'}}).range(item.from,item.to)),true);}return;}
   const cleared=update.transactions.some(transaction=>transaction.effects.some(effect=>effect.is(clearEffect))),refresh=update.transactions.flatMap(transaction=>transaction.effects).find(effect=>effect.is(refreshEffect));
   const compositionEnded=this.waiting||update.transactions.some(transaction=>transaction.effects.some(effect=>effect.is(setComposing)));
   if(update.docChanged||update.viewportChanged||refresh||cleared||compositionEnded||!enabled||syntaxTree(update.startState)!==syntaxTree(update.state)){
    this.invalidate();this.waiting=false;this.matches=[];this.decorations=Decoration.none;if(menuState?.owner===view)closeMenu();
    if(!cleared&&enabled)this.schedule(refresh?refresh.value:update.docChanged||compositionEnded?700:250);
   }else if(update.selectionSet&&menuState?.owner===view)closeMenu();
  }
  async check(){
   const owner=this.view,configured=settings();if(!this.alive||owner!==getView()||!owner.dom.isConnected||!configured.enabled||isComposing(owner))return;
   const doc=owner.state.doc,ticket=++this.generation;let text=texts.get(doc);if(text===undefined){text=doc.toString();texts.set(doc,text);}
   const excluded=[],preview=owner.state.field(scientificPreview,false);preview?.between(0,doc.length,(from,to,value)=>{if(value.spec.widget?.kind==='math')excluded.push({from:Math.min(from,value.spec.widget.from),to});});
   const candidates=spellingCandidates(text,{ranges:owner.visibleRanges,maxWords:300,maxCharacters:40000,tree:syntaxTree(owner.state),excluded}).items.filter(item=>!ignored.has(ignoreKey(item.word)));
   const words=[...new Set(candidates.map(item=>item.word))],missing=words.filter(word=>!cache.has(key(configured.language,word)));
   const valid=()=>this.alive&&ticket===this.generation&&owner===getView()&&owner.dom.isConnected&&owner.state.doc===doc&&settings().enabled&&settings().language===configured.language&&!isComposing(owner);
   try{
    if(missing.length){const response=await request({words:missing,language:configured.language});if(!valid())return;const found=new Map((response.items||[]).filter(item=>typeof item.word==='string').map(item=>[item.word,item]));
     for(const word of missing){const item=found.get(word);if(item)cacheSet(configured.language,word,{suggestions:Array.isArray(item.suggestions)?item.suggestions:[],suggestionsPending:item.suggestionsPending===true});else if(!response.truncated)cacheSet(configured.language,word,null);}
    }
    if(!valid())return;lastError='';const matches=candidates.flatMap(item=>{const cached=cache.get(key(configured.language,item.word));return cached&&!ignored.has(ignoreKey(item.word))?[{...item,...cached}]:[];});owner.dispatch({effects:publish.of({ticket,doc,language:configured.language,matches})});
   }catch(error){if(valid()&&lastError!==error.message){lastError=error.message;onError(error);}}
  }
  destroy(){this.alive=false;this.invalidate();instances.delete(this);if(menuState?.owner===this.view)closeMenu();this.view.dom.removeEventListener('contextmenu',this.context,true);this.view.dom.removeEventListener('keydown',this.keyboard,true);}
 }
 const plugin=ViewPlugin.fromClass(SpellingPlugin,{decorations:instance=>instance.decorations});
 return {extension:plugin,refresh(){for(const instance of instances)instance.refresh(0);},clear(){closeMenu();for(const instance of instances){instance.invalidate();const ticket=instance.generation;queueMicrotask(()=>{if(instance.alive&&ticket===instance.generation&&instance.view.dom.isConnected)instance.view.dispatch({effects:clearEffect.of(null)});});}}};
}
