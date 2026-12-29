import {SearchQuery,getSearchQuery,setSearchQuery,findNext,findPrevious,selectMatches,replaceNext,replaceAll,closeSearchPanel,searchPanelOpen} from '@codemirror/search';
import {EditorState,StateEffect,StateField} from '@codemirror/state';
import {keymap,runScopeHandlers} from '@codemirror/view';

const setReplacementOpen=StateEffect.define();
export const documentSearchUI=StateField.define({create:()=>false,update(value,tr){for(const effect of tr.effects)if(effect.is(setReplacementOpen))value=effect.value;return value;}});

const rememberSearchSelection=StateEffect.define({map:(selection,changes)=>selection?.map(changes)??null});
const setSearchScope=StateEffect.define();
const searchScope=StateField.define({
 create:()=>null,
 update(ranges,tr){
  for(const effect of tr.effects)if(effect.is(setSearchScope))return effect.value;
  return ranges&&tr.docChanged?ranges.map(({from,to})=>({from:tr.changes.mapPos(from,-1),to:tr.changes.mapPos(to,1)})):ranges;
 }
});
// The search engine uses this predicate for highlighting, navigation and replacements.
function inSearchScope(_text,state,from,to){
 return state.field(searchScope).some(range=>range.from<range.to&&from>=range.from&&to<=range.to);
}
const searchEntrySelection=StateField.define({
 create:()=>null,
 update(selection,tr){
  for(const effect of tr.effects)if(effect.is(rememberSearchSelection))return effect.value;
  // Select All Matches is an explicit editor selection, so leave it in place.
  if(tr.isUserEvent('select.search.matches'))return null;
  return selection?.map(tr.changes)??null;
 }
});
export const restoreSearchSelection=[searchEntrySelection,searchScope,keymap.of([
 {key:'Mod-Shift-l',scope:'editor search-panel',run:view=>{
  if(!searchPanelOpen(view.state))return false;
  if(getSearchQuery(view.state).valid&&selectMatches(view))view.focus();
  return true;
 }}
]),EditorState.transactionFilter.of(tr=>{
 if(!tr.effects.length)return tr;
 const before=searchPanelOpen(tr.startState),after=searchPanelOpen(tr.state);
 if(before===after){
  // Refocusing the built-in search can install a fresh query from the selection.
  if(after&&tr.startState.field(searchScope)&&tr.effects.some(effect=>effect.is(setSearchQuery))){
   const query=getSearchQuery(tr.state);
   if(query.test!==inSearchScope&&!tr.effects.some(effect=>effect.is(setSearchScope))){
    return [tr,{effects:setSearchQuery.of(new SearchQuery({...query,test:inSearchScope})),sequential:true}];
   }
  }
  return tr;
 }
 if(after)return [tr,{effects:rememberSearchSelection.of(tr.startState.selection.map(tr.changes)),sequential:true}];
 const original=tr.startState.field(searchEntrySelection);
 const query=getSearchQuery(tr.state);
 return [tr,{effects:[rememberSearchSelection.of(null),setSearchScope.of(null),...(query.test===inSearchScope?[setSearchQuery.of(new SearchQuery({...query,test:undefined}))]:[])],sequential:true,
  ...(original?{selection:original.map(tr.changes),scrollIntoView:true}:{})}];
})];

export function createDocumentSearchPanel(view,{onComposition=()=>{}}={}){
 const dom=document.createElement('div');dom.className='cm-search document-search-panel';dom.setAttribute('aria-label','文内查找与替换');
 dom.innerHTML='<div class="document-search-row"><button type="button" data-replace-toggle aria-label="展开替换" aria-expanded="false" title="展开替换">›</button><input class="document-search-input" name="search" aria-label="查找" placeholder="在当前文稿中查找…" autocomplete="off" spellcheck="false" main-field><span class="document-search-count" role="status" aria-live="polite"></span><button type="button" name="prev" aria-label="上一处" title="上一处 · ⇧Enter / ⌘⇧G">↑</button><button type="button" name="next" aria-label="下一处" title="下一处 · Enter / ⌘G">↓</button><div class="document-search-options" role="group" aria-label="查找选项"><label title="区分大小写"><input type="checkbox" name="case" aria-label="区分大小写"><span>Aa</span></label><label title="全词匹配"><input type="checkbox" name="word" aria-label="全词匹配"><span>整词</span></label><label title="正则表达式"><input type="checkbox" name="re" aria-label="正则表达式"><span>.*</span></label></div><button type="button" name="select" class="document-search-select" title="选中全部匹配 · ⌘⇧L" aria-label="选中全部匹配">全选匹配</button><button type="button" name="close" aria-label="关闭查找" title="关闭查找 · Esc">×</button></div><div class="document-search-replace" hidden><input name="replace" aria-label="替换" placeholder="替换为（留空表示删除）" autocomplete="off" spellcheck="false"><button type="button" name="replace">替换</button><button type="button" name="replaceAll">全部替换</button></div>';
 const search=dom.querySelector('input[name=search]'),replacement=dom.querySelector('input[name=replace]'),caseField=dom.querySelector('[name=case]'),word=dom.querySelector('[name=word]'),regexp=dom.querySelector('[name=re]'),count=dom.querySelector('[role=status]'),replaceRow=dom.querySelector('.document-search-replace'),toggle=dom.querySelector('[data-replace-toggle]');
 const scopeOption=document.createElement('label');scopeOption.title='只在打开查找时选中的内容中搜索';
 const scopeCheckbox=document.createElement('input');scopeCheckbox.type='checkbox';scopeCheckbox.setAttribute('aria-label','选区内查找');
 const scopeText=document.createElement('span');scopeText.textContent='选区';
 scopeOption.append(scopeCheckbox,scopeText);dom.querySelector('.document-search-options').append(scopeOption);
 let query=getSearchQuery(view.state),generation=0,timer,compositionTimer,composing=false,replaceVisible=view.state.field(documentSearchUI,false)||false,matches=[],complete=false,dead=false;
 const button=name=>dom.querySelector('button[name='+name+']');
 function controls(){const valid=query.valid&&!composing;for(const name of ['next','prev','select'])button(name).disabled=!valid;toggle.disabled=view.state.readOnly;toggle.hidden=view.state.readOnly;replaceRow.hidden=!replaceVisible||view.state.readOnly;for(const name of ['replace','replaceAll'])button(name).disabled=!valid||view.state.readOnly;toggle.setAttribute('aria-expanded',String(!replaceRow.hidden));toggle.setAttribute('aria-label',replaceRow.hidden?'展开替换':'收起替换');toggle.title=replaceRow.hidden?'展开替换':'收起替换';search.setAttribute('aria-invalid',String(!!query.search&&!query.valid));
  scopeCheckbox.checked=!!view.state.field(searchScope);
  scopeOption.hidden=!scopeCheckbox.checked&&!view.state.field(searchEntrySelection)?.ranges.some(range=>!range.empty);
  scopeCheckbox.disabled=composing;
  search.placeholder=scopeCheckbox.checked?'在选区中查找…':'在当前文稿中查找…';
 }
 function label(){if(!query.search){count.textContent='';return;}if(!query.valid){count.textContent='正则无效';return;}if(!complete&&!matches.length){count.textContent='正在查找…';return;}const selection=view.state.selection.main;let low=0,high=matches.length;while(low<high){const mid=(low+high)>>>1;if(matches[mid][0]<selection.from)low=mid+1;else high=mid;}const current=matches[low]?.[0]===selection.from&&matches[low]?.[1]===selection.to?low+1:0;count.textContent=matches.length?`${current} / ${matches.length}${complete?'':'+'}`:'没有匹配';}
 function tally(){clearTimeout(timer);const ticket=++generation;matches=[];complete=false;label();if(!query.valid)return;const state=view.state,cursor=query.getCursor(state);timer=setTimeout(function chunk(){if(dead||ticket!==generation)return;const started=performance.now();let steps=0;while(steps++<200&&performance.now()-started<6){const next=cursor.next();if(next.done){complete=true;break;}matches.push([next.value.from,next.value.to]);if(matches.length===10000)break;}label();if(!complete&&matches.length<10000)timer=setTimeout(chunk,0);},100);}
 function sync(value){query=value;if(!composing){if(search.value!==value.search)search.value=value.search;if(replacement.value!==value.replace)replacement.value=value.replace;caseField.checked=value.caseSensitive;word.checked=value.wholeWord;regexp.checked=value.regexp;}controls();}
 function commit(){if(dead||composing)return;const next=new SearchQuery({search:search.value,replace:replacement.value,caseSensitive:caseField.checked,wholeWord:word.checked,regexp:regexp.checked,test:query.test});if(!next.eq(query)){view.dispatch({effects:setSearchQuery.of(next)});}controls();}
 function composingChanged(active){composing=active;dom.dataset.composing=String(active);controls();onComposition(active);}
 for(const input of [search,replacement]){
  input.addEventListener('input',commit);input.addEventListener('change',commit);
  input.addEventListener('compositionstart',()=>{clearTimeout(compositionTimer);generation++;clearTimeout(timer);composingChanged(true);});
  input.addEventListener('compositionend',()=>{clearTimeout(compositionTimer);compositionTimer=setTimeout(()=>{if(dead)return;composingChanged(false);commit();tally();},40);});
 }
 for(const input of [caseField,word,regexp])input.onchange=commit;
 scopeCheckbox.onchange=()=>{
  if(composing||dead){controls();return;}
  const ranges=scopeCheckbox.checked?view.state.field(searchEntrySelection)?.ranges.filter(range=>!range.empty):null;
  const test=ranges?.length?inSearchScope:undefined;
  view.dispatch({effects:[setSearchScope.of(test?ranges:null),setSearchQuery.of(new SearchQuery({...query,test}))]});
 };
 const run=action=>{if(composing||dead)return;commit();if(query.valid)action(view);};
 button('next').onclick=()=>run(findNext);button('prev').onclick=()=>run(findPrevious);button('select').onclick=()=>run(owner=>{selectMatches(owner);owner.focus();});button('replace').onclick=()=>run(replaceNext);button('replaceAll').onclick=()=>run(replaceAll);button('close').onclick=()=>{if(!composing)closeSearchPanel(view);};
 toggle.onclick=()=>{if(composing||view.state.readOnly)return;replaceVisible=!replaceVisible;view.dispatch({effects:setReplacementOpen.of(replaceVisible)});controls();if(replaceVisible)replacement.focus();else search.focus();};
 dom.addEventListener('keydown',event=>{if(composing||event.isComposing||event.keyCode===229){event.stopPropagation();return;}commit();if(runScopeHandlers(view,event,'search-panel')){event.preventDefault();event.stopPropagation();}else if(event.key==='Enter'&&event.target===search){event.preventDefault();run(event.shiftKey?findPrevious:findNext);}else if(event.key==='Enter'&&event.target===replacement){event.preventDefault();run(replaceNext);}});
 sync(query);tally();
 return {dom,top:true,pos:80,mount(){search.focus();search.select();},update(update){replaceVisible=update.state.field(documentSearchUI,false)||false;const next=getSearchQuery(update.state),changed=!next.eq(query);if(changed)sync(next);else controls();if(changed||update.docChanged)tally();else if(update.selectionSet)label();},destroy(){dead=true;generation++;clearTimeout(timer);clearTimeout(compositionTimer);if(composing)onComposition(false);}};
}
