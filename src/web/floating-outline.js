import {EditorView} from '@codemirror/view';
import {foldEffect,foldedRanges,unfoldEffect} from '@codemirror/language';
import {isComposing} from './composition.js';
import {collectHeadings,headingAt,mapBodyEdit} from './outline-model.mjs';
import {assignHeadingAnchors} from './link-model.mjs';

function sectionRange(doc,headings,index){
  const heading=headings[index];
  if(!heading)return null;
  const from=doc.lineAt(heading.to).to;
  let next=index+1;
  while(next<headings.length&&headings[next].level>heading.level)next++;
  const to=next===headings.length?doc.length:doc.lineAt(headings[next].from).from-1;
  return to>from+1?{from,to}:null;
}
function isFolded(state,range){
  if(!range)return false;
  let matching=false;
  foldedRanges(state).between(range.from,range.from,(a,b)=>{if(a===range.from&&b===range.to)matching=true;});
  return matching;
}
export function revealPosition(state,position){
  const effects=[];
  foldedRanges(state).between(position,position,(from,to)=>{
    if(position>from&&position<=to)effects.push(unfoldEffect.of({from,to}));
  });
  return effects;
}

export function createFloatingOutline({getView,settings,persist,copyText,feedback}) {
  const root=document.getElementById('floating-outline'),mini=document.getElementById('outline-mini'),panel=document.getElementById('outline-panel'),nav=document.getElementById('outline');
  const pin=document.getElementById('outline-pin'),count=document.getElementById('outline-count'),miniRows=document.getElementById('outline-mini-rows');
  let headings=[],rendered=false,active=-1,source=null,enterTimer,leaveTimer,expanded=false,attached=null,scrollHandler,keyboardFocus=false;
  const fold=document.getElementById('outline-fold-section'),copy=document.getElementById('outline-copy-section');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function expand(value) {
    document.getElementById('editor').dataset.outlinePinned=String(!!settings.outlinePinned);
    clearTimeout(enterTimer);clearTimeout(leaveTimer);
    if(value){renderHeadings();syncSectionActions();}
    if(expanded===value)return;
    expanded=value;root.classList.toggle('expanded',value);mini.setAttribute('aria-expanded',String(value));panel.inert=!value;panel.setAttribute('aria-hidden',String(!value));
    if(value)requestAnimationFrame(()=>{const item=nav.querySelector('[aria-current="location"]');if(!item)return;const a=item.getBoundingClientRect(),b=nav.getBoundingClientRect();if(a.top<b.top)nav.scrollTop+=a.top-b.top;else if(a.bottom>b.bottom)nav.scrollTop+=a.bottom-b.bottom;});
  }
  function preferences() {
    const position=['left','right','off'].includes(settings.outlinePosition)?settings.outlinePosition:'right';
    root.dataset.side=position;root.hidden=position==='off'||!headings.length;
    document.getElementById('editor').dataset.outlineSide=root.hidden?'off':position;
    document.getElementById('editor').dataset.outlinePinned=String(!!settings.outlinePinned);
    pin.setAttribute('aria-pressed',String(!!settings.outlinePinned));pin.title=settings.outlinePinned?'取消固定大纲':'固定展开';
    pin.setAttribute('aria-label',pin.title);
    document.querySelectorAll('[data-outline-position]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.outlinePosition===position)));
    expand(!!settings.outlinePinned);
  }
  function compact() {
    miniRows.replaceChildren();
    const start=Math.max(0,Math.min(active-7,headings.length-18)),end=Math.min(headings.length,start+18);
    for(let index=start;index<end;index++) {
      const heading=headings[index],row=document.createElement('span');row.className='outline-mini-row'+(index===active?' active':'');row.style.setProperty('--depth',heading.level-1);
      const line=document.createElement('span');line.className='mini-rule';const title=document.createElement('span');title.className='mini-title';title.textContent=heading.title;
      row.append(line,title);miniRows.append(row);
    }
    document.getElementById('outline-mini-count').textContent=String(headings.length).padStart(2,'0');
  }
  function setActive(position) {
    const index=headingAt(headings,position);if(index===active)return;
    nav.children[active]?.removeAttribute('aria-current');
    active=index;nav.children[active]?.setAttribute('aria-current','location');compact();if(expanded)syncSectionActions();
  }
  function locate(index) {
    const view=getView(),heading=headings[index];if(!view||!heading||isComposing(view))return;
    // Source markers can change heading height; let CodeMirror anchor the target through layout.
    view.dispatch({selection:{anchor:heading.from},effects:[...revealPosition(view.state,heading.from),EditorView.scrollIntoView(heading.from,{y:'start',yMargin:36})]});view.focus();setActive(heading.from);
    view.requestMeasure({read:()=>({top:Math.max(0,view.lineBlockAt(heading.from).top-36),start:view.scrollDOM.scrollTop}),write:({top,start})=>{
      if(view!==getView())return;
      if(reduced.matches||Math.abs(top-start)>1800)view.scrollDOM.scrollTo({top,behavior:'auto'});
      else view.scrollDOM.scrollTo({top,behavior:'smooth'});
    }});
  }
  function renderHeadings(){
    if(rendered)return;rendered=true;
    const fragment=document.createDocumentFragment();
    const minimum=Math.min(...headings.map(heading=>heading.level),1);
    headings.forEach((heading,index)=>{
      const button=document.createElement('button');button.type='button';button.className='outline-heading';button.style.setProperty('--depth',heading.level-minimum);button.title=heading.title;
      const level=document.createElement('span');level.className='outline-level';level.textContent='H'+heading.level;
      const title=document.createElement('span');title.className='outline-title';title.textContent=heading.title;button.append(level,title);button.addEventListener('click',()=>locate(index));fragment.append(button);
    });
    nav.replaceChildren(fragment);
    nav.children[active]?.setAttribute('aria-current','location');
    markFolds();
  }
  function syncSectionActions(){
    const view=getView(),heading=headings[active],range=view&&sectionRange(view.state.doc,headings,active);
    const collapsed=view&&isFolded(view.state,range);
    fold.disabled=!range;copy.disabled=!heading;
    fold.textContent=collapsed?'展开本节':'折叠本节';
    fold.title=range?`${fold.textContent} · ${view.state.doc.lineAt(range.to).number-view.state.doc.lineAt(range.from).number} 行正文`:fold.textContent;
    copy.title=heading?`复制链接 · ${heading.title}`:'复制本节链接';
  }
  function markFolds(){
    const view=getView();
    if(!view||source!==view.state.doc||!rendered)return;
    for(const [index,button] of [...nav.children].entries()){
      const range=sectionRange(view.state.doc,headings,index);
      const collapsed=isFolded(view.state,range);
      button.classList.toggle('section-folded',collapsed);
      if(collapsed)button.setAttribute('aria-label',`${headings[index].title}，正文已折叠`);
      else button.removeAttribute('aria-label');
    }
    syncSectionActions();
  }
  function sectionAction(action,index){
    const view=getView();
    if(!view||isComposing(view))return;
    refresh(view.state.doc);
    const selected=index??headingAt(headings,view.state.selection.main.head),heading=headings[selected];
    if(!heading){feedback('文稿没有可操作的章节。');return;}
    if(action==='copy'){
      const {title,id}=assignHeadingAnchors(headings)[selected];
      const label=title.replace(/[\\[\]]/g,'\\$&');
      copyText(`[${label}](#${encodeURIComponent(id)})`).then(
        ()=>{if(view===getView())feedback('已复制本节的 Markdown 链接。');},
        ()=>{if(view===getView())feedback('章节链接复制未完成，请重试。');});
      return;
    }
    const range=sectionRange(view.state.doc,headings,selected);
    if(!range){feedback('本节没有可折叠的正文。');return;}
    const collapsed=isFolded(view.state,range);
    const covered=view.state.selection.ranges.some(selection=>selection.to>range.from&&selection.from<=range.to);
    view.dispatch({
      effects:(collapsed?unfoldEffect:foldEffect).of(range),
      ...(!collapsed&&covered?{selection:{anchor:heading.from}}:{})
    });
    markFolds();
  }
  fold.onclick=()=>sectionAction('fold',active);
  copy.onclick=()=>sectionAction('copy',active);
  function refresh(doc) {
    if(doc===source)return;source=doc;headings=collectHeadings(doc.toString());active=-1;nav.replaceChildren();
    rendered=false;if(expanded)renderHeadings();
    count.textContent=`${headings.length} 个标题`;root.hidden=settings.outlinePosition==='off'||!headings.length;
    document.getElementById('editor').dataset.outlineSide=root.hidden?'off':settings.outlinePosition;
    setActive(getView()?.state.selection.main.head||0);
  }
  function measure() {
    const view=getView();if(!view||isComposing(view))return;
    view.requestMeasure({key:root,read:()=>{const scroller=view.scrollDOM;if(scroller.scrollTop>0&&scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-4)return view.state.doc.length;return view.lineBlockAtHeight(Math.max(0,scroller.getBoundingClientRect().top+60-view.documentTop)).from;},write:position=>{if(view===getView()&&!isComposing(view))setActive(position);}});
  }
  function attach(view,defer=false) {
    if(attached&&scrollHandler)attached.scrollDOM.removeEventListener('scroll',scrollHandler);
    attached=view;source=null;scrollHandler=()=>measure();view.scrollDOM.addEventListener('scroll',scrollHandler,{passive:true});
    if(defer){headings=[];active=-1;rendered=false;nav.replaceChildren();miniRows.replaceChildren();preferences();}
    else refresh(view.state.doc);
  }
  function hoverOpen(){clearTimeout(leaveTimer);clearTimeout(enterTimer);if(!expanded)enterTimer=setTimeout(()=>expand(true),45);}
  root.addEventListener('pointerenter',hoverOpen);mini.addEventListener('pointerenter',hoverOpen);
  root.addEventListener('pointerleave',()=>{clearTimeout(enterTimer);if(!settings.outlinePinned)leaveTimer=setTimeout(()=>{if(!keyboardFocus||!root.contains(document.activeElement))expand(false);},210);});
  root.addEventListener('pointerdown',()=>{keyboardFocus=false;});
  document.addEventListener('keydown',event=>{if(event.key==='Tab')keyboardFocus=true;},true);
  root.addEventListener('focusin',()=>expand(true));
  root.addEventListener('focusout',()=>{if(!settings.outlinePinned)leaveTimer=setTimeout(()=>{if(!root.contains(document.activeElement)&&!root.matches(':hover'))expand(false);},160);});
  mini.addEventListener('click',()=>expand(true));
  pin.addEventListener('click',()=>{settings.outlinePinned=!settings.outlinePinned;persist();preferences();if(!settings.outlinePinned)expand(true);});
  document.getElementById('outline-close').addEventListener('click',()=>{settings.outlinePinned=false;persist();pin.setAttribute('aria-pressed','false');if(!isComposing(getView()))getView()?.focus();expand(false);});
  root.addEventListener('keydown',event=>{if(event.key==='Escape'&&!isComposing(getView())){event.preventDefault();event.stopPropagation();settings.outlinePinned=false;pin.setAttribute('aria-pressed','false');persist();getView()?.focus();expand(false);}});
  document.addEventListener('pointerdown',event=>{if(expanded&&!settings.outlinePinned&&!root.contains(event.target))expand(false);});
  document.querySelectorAll('[data-outline-position]').forEach(button=>button.addEventListener('click',()=>{settings.outlinePosition=button.dataset.outlinePosition;persist();preferences();}));
  function changed(update){
    if(source!==update.startState.doc)return;
    const mapped=mapBodyEdit(headings,source,update.changes);
    if(mapped){headings=mapped;source=update.state.doc;}
  }
  preferences();return {refresh,changed,attach,preferences,markFolds,sectionAction,selection:position=>setActive(position),measure,open:()=>{if(settings.outlinePosition==='off'){settings.outlinePosition='right';persist();preferences();}expand(true);}};
}
