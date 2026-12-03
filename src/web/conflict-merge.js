import {conflictPlan,mergedSource} from './conflict-model.mjs';
import {restoreEditorFocus} from './editor-focus.js';
const format=text=>{if(!text)return '无内容';const eols=new Set(text.match(/\r\n|\r|\n/g)||[]);return (text.startsWith('\ufeff')?'UTF-8 BOM · ':'')+(eols.size>1?'混合行尾':eols.has('\r\n')?'CRLF':eols.has('\r')?'CR':eols.has('\n')?'LF':'无换行');};
export function createConflictMerge({getView,isComposing,onOpenChange}){
 const dialog=document.createElement('dialog');dialog.id='conflict-merge';dialog.setAttribute('aria-labelledby','merge-title');dialog.innerHTML='<header><div><p class="visual-eyebrow">RESOLVE CHANGES</p><h2 id="merge-title">逐段处理冲突</h2><p class="merge-document"></p></div><button data-close aria-label="关闭冲突处理">×</button></header><div class="merge-toolbar"><div class="merge-review"><span class="merge-progress" role="status"></span><nav aria-label="浏览差异"><button type="button" data-step="-1" aria-label="上一处差异">↑</button><span class="merge-location" role="status"></span><button type="button" data-step="1" aria-label="下一处差异">↓</button></nav></div><div><button data-all=current>全部保留当前</button><button data-all=disk>全部使用磁盘</button></div></div><div class="merge-hunks"></div><section class="merge-preview" hidden><h3>合并结果预览</h3><pre tabindex="0" aria-label="合并结果预览"></pre></section><p class="merge-message" role="status"></p><footer><span>仅应用到编辑器 · 可撤销，确认后保存</span><div><button data-refresh>重新比较</button><button data-back hidden>返回选择</button><button data-confirm>预览合并结果</button></div></footer>';
 document.body.append(dialog);const hunks=dialog.querySelector('.merge-hunks'),preview=dialog.querySelector('.merge-preview'),confirm=dialog.querySelector('[data-confirm]'),message=dialog.querySelector('.merge-message'),back=dialog.querySelector('[data-back]');
 const location=dialog.querySelector('.merge-location'),steps=[...dialog.querySelectorAll('[data-step]')];
 let plan,choices={},config,showingPreview=false,busy=false,panelComposing=false,generation=0,endTimer,activeDifference=0;
 function updateNavigation(){
  const count=plan?.hunks.length??0;
  location.textContent=count?`${activeDifference+1} / ${count}`:'';
  steps[0].parentElement.hidden=count<2;
  steps.forEach((button,index)=>{button.disabled=busy||panelComposing||(index===0?activeDifference===0:activeDifference>=count-1);});
  for(const [index,section] of [...hunks.children].entries()){
   if(count&&index===activeDifference)section.setAttribute('aria-current','true');else section.removeAttribute('aria-current');
  }
 }
 function step(direction){
  if(busy||panelComposing||showingPreview||plan.hunks.length<2)return;
  const next=activeDifference+direction;
  if(next<0||next>=plan.hunks.length)return;
  activeDifference=next;
  updateNavigation();
  const heading=hunks.children[next].querySelector('h3');
  heading.focus({preventScroll:true});
  hunks.children[next].scrollIntoView({block:'start',inline:'nearest'});
 }
 steps.forEach(button=>button.onclick=()=>step(Number(button.dataset.step)));
 dialog.addEventListener('keydown',event=>{
  if(event.isComposing||event.metaKey||event.ctrlKey||event.altKey)return;
  const navigation=event.target.closest('.merge-review,.merge-hunk h3,[data-choice],[data-close]');
  if(!navigation||!['ArrowUp','ArrowDown'].includes(event.key))return;
  event.preventDefault();
  step(event.key==='ArrowUp'?-1:1);
 });
 dialog.addEventListener('focusin',event=>{
  const section=event.target.closest('.merge-hunk');
  if(!section)return;
  const index=Number(section.dataset.difference);
  if(activeDifference!==index){activeDifference=index;updateNavigation();}
 });
 function controls(){const readOnly=!!config?.readOnly;const remaining=plan?.hunks.filter(h=>!choices[h.id]).length||0;dialog.querySelector('.merge-progress').textContent=plan?.hunks.length?plan.hunks.length+' 个差异段'+(readOnly?'':' · '+(remaining?'还需选择 '+remaining+' 段':'已全部选择')):readOnly?'两侧内容一致':'两侧内容一致，可确认磁盘版本';confirm.disabled=busy||panelComposing||!!remaining;confirm.textContent=busy?'正在核对…':showingPreview?'应用合并':plan?.hunks.length?'预览合并结果':'预览一致内容';back.hidden=!showingPreview;for(const button of dialog.querySelectorAll('[data-all],[data-choice],[data-refresh],[data-back]'))button.disabled=busy||panelComposing;dialog.querySelector('.merge-toolbar').hidden=showingPreview;updateNavigation();}
 function render(){hunks.replaceChildren();preview.hidden=true;hunks.hidden=false;showingPreview=false;message.textContent='';
  if(!plan.hunks.length){const empty=document.createElement('p');empty.className='merge-empty';empty.textContent=config.readOnly?'当前文稿与磁盘内容完全一致。':'当前编辑与磁盘内容完全一致。可预览并确认当前磁盘版本，再手动保存。';hunks.append(empty);}
  for(const hunk of plan.hunks){const section=document.createElement('section');section.className='merge-hunk';section.dataset.difference=hunk.id;section.setAttribute('role','group');section.setAttribute('aria-label','差异 '+(hunk.id+1));const heading=document.createElement('h3');heading.tabIndex=-1;heading.textContent='差异 '+(hunk.id+1)+' · '+(hunk.kind==='bom'?'UTF-8 BOM':hunk.kind==='bulk'?'差异较多，作为完整区段处理（未省略内容）':hunk.formatOnly?'行尾格式不同':hunk.whitespaceOnly?'空白字符不同':'当前第 '+hunk.leftLine+' 行 / 磁盘第 '+hunk.rightLine+' 行');section.append(heading);const columns=document.createElement('div');columns.className='merge-sides';
   for(const [side,title,source] of [['current','当前编辑',hunk.left],['disk','磁盘内容',hunk.right]]){const panel=document.createElement('div');panel.className='merge-side';panel.dataset.side=side;const label=document.createElement('div');label.className='merge-side-label';const name=document.createElement('strong'),info=document.createElement('span');name.textContent=title;info.textContent=hunk.kind==='bom'?'编码标记':format(source);label.append(name,info);const pre=document.createElement('pre');pre.tabIndex=0;pre.textContent=hunk.kind==='bom'?(source?'带 BOM':'无 BOM'):!source?'（此处没有内容）':hunk.formatOnly||hunk.whitespaceOnly?source.replace(/\r\n|\r|\n|[ \t]/g,mark=>mark===' '?'·':mark==='\t'?'⇥':mark==='\r\n'?'↵ CRLF\n':mark==='\r'?'↵ CR\n':'↵ LF\n'):source;const button=document.createElement('button');button.dataset.choice=side;button.textContent=side==='current'?'保留当前编辑':'使用磁盘内容';button.setAttribute('aria-pressed',String(choices[hunk.id]===side));panel.classList.toggle('chosen',choices[hunk.id]===side);button.onclick=()=>{if(busy||panelComposing)return;choices[hunk.id]=side;for(const sibling of columns.children){const selected=sibling.dataset.side===side;sibling.classList.toggle('chosen',selected);sibling.querySelector('button').setAttribute('aria-pressed',String(selected));}controls();};panel.append(label,pre);if(!config.readOnly)panel.append(button);columns.append(panel);}
   section.append(columns);hunks.append(section);
  }controls();
 }
 function close(){if(busy||panelComposing)return;generation++;clearTimeout(endTimer);if(dialog.open){dialog.close();onOpenChange(false);restoreEditorFocus(getView());}}
 dialog.querySelector('[data-close]').onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 dialog.querySelectorAll('[data-all]').forEach(button=>button.onclick=()=>{if(busy||panelComposing)return;for(const hunk of plan.hunks)choices[hunk.id]=button.dataset.all;render();});
 back.onclick=()=>{if(busy||panelComposing)return;showingPreview=false;preview.hidden=true;hunks.hidden=false;message.textContent='';controls();};
 confirm.onclick=async()=>{if(confirm.disabled)return;const raw=mergedSource(plan,choices);if(!showingPreview){preview.querySelector('pre').textContent=raw.replace(/^\ufeff/,'');preview.querySelector('h3').textContent='合并结果预览 · '+format(raw);preview.hidden=false;hunks.hidden=true;showingPreview=true;controls();return;}busy=true;controls();message.textContent='正在确认磁盘仍是预览时的版本…';try{await config.apply(raw);busy=false;close();}catch(error){message.textContent=error.message;busy=false;controls();}};
 dialog.querySelector('[data-refresh]').onclick=async()=>{if(busy||panelComposing)return;const ticket=generation;busy=true;controls();message.textContent='正在重新读取磁盘…';try{const disk=await config.refresh();if(ticket!==generation)return;plan=conflictPlan(plan.current,disk);activeDifference=0;hunks.scrollTop=0;choices={};busy=false;render();message.textContent='已重新比较，请重新选择差异段。';}catch(error){message.textContent=error.message;busy=false;controls();}};
 dialog.addEventListener('compositionstart',()=>{clearTimeout(endTimer);panelComposing=true;controls();});dialog.addEventListener('compositionend',()=>{endTimer=setTimeout(()=>{panelComposing=false;controls();},60);});
 return {open(options){if(!getView()||isComposing(getView())||dialog.open)return;const next=conflictPlan(options.current,options.disk);config=options;dialog.dataset.readOnly=String(!!options.readOnly);dialog.querySelector('h2').textContent=options.readOnly?'比较磁盘版本':'逐段处理冲突';plan=next;activeDifference=0;hunks.scrollTop=0;choices={};generation++;panelComposing=false;busy=false;onOpenChange(true);dialog.querySelector('.merge-document').textContent=options.name+' · 比较期间正文保持原样';render();dialog.showModal();dialog.querySelector('[data-close]').focus();},isOpen:()=>dialog.open,action(name){if(name==='undo'||name==='redo')message.textContent=config.readOnly?'请先关闭比较。':'请先应用或关闭冲突处理，再撤销正文。';},close};
}
