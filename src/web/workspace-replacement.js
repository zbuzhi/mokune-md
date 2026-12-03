import {restoreEditorFocus} from './editor-focus.js';
import {decodeSource} from './source.mjs';

export function createWorkspaceReplacement({request,getView,isComposing,onOpenChange,applyUpdates,onComplete,review}){
 const dialog=document.createElement('dialog');dialog.id='workspace-replacement';dialog.setAttribute('aria-labelledby','workspace-replacement-title');
 dialog.innerHTML='<header><div><h2 id="workspace-replacement-title">跨文件替换预览</h2><p data-query></p></div><button data-close aria-label="关闭替换预览">×</button></header><div class="replacement-controls"><label>替换为<textarea aria-label="预览替换内容" rows="2" maxlength="10000" spellcheck="false"></textarea></label><button data-preview>重新预览</button><p>正则模式支持 $1…$99、$&（完整匹配）、$$（美元符号）。换行可直接输入。</p></div><p class="replacement-status" role="status" aria-live="polite"></p><section class="replacement-issues" aria-label="需要检查的文稿" hidden><ul></ul></section><div class="replacement-body"><aside><label class="replacement-select-all"><input type="checkbox" data-all>选择全部文件</label><div class="replacement-files" aria-label="待替换文件"></div></aside><section class="replacement-inspector"><div class="replacement-detail-header"><strong data-path>选择文件查看修改</strong><div><button data-prev aria-label="上一处预览修改">‹</button><span data-change-count></span><button data-next aria-label="下一处预览修改">›</button></div></div><div class="replacement-diff"><section><h3>替换前</h3><pre data-before tabindex="0"></pre></section><section><h3>替换后</h3><pre data-after tabindex="0"></pre></section></div><p class="replacement-context">逐处显示修改及上下文；每侧最多 20,000 字符。应用使用本次方案的完整内容。</p></section></div><footer><p>已打开文稿修改编辑内容，按自动保存设置处理；其他文稿写入磁盘。保留替换前版本。</p><div><button data-undo hidden>撤销上次跨文件替换</button><button data-apply disabled>应用所选替换</button></div></footer>';
 document.body.append(dialog);
 const issues=dialog.querySelector('.replacement-issues'),issueList=issues.querySelector('ul');
 const status=dialog.querySelector('[role=status]'),files=dialog.querySelector('.replacement-files'),replace=dialog.querySelector('textarea'),apply=dialog.querySelector('[data-apply]'),preview=dialog.querySelector('[data-preview]'),undo=dialog.querySelector('[data-undo]'),all=dialog.querySelector('[data-all]');
 let options,plan=null,selected=new Set(),generation=0,detailGeneration=0,detail=null,changeIndex=0,composing=false,busy='',canUndo=false;
 function updateButtons(){apply.disabled=!!busy||composing||!plan||!selected.size;preview.disabled=!!busy||composing;undo.disabled=!!busy||composing;all.disabled=!!busy||composing;replace.disabled=busy==='apply';files.querySelectorAll('input').forEach(input=>input.disabled=!!busy||composing);dialog.querySelector('[data-close]').disabled=busy==='apply'||composing;}
 function showFailure(error){
  if(typeof error.canUndo==='boolean'){canUndo=error.canUndo;undo.hidden=!canUndo;onComplete(canUndo);}
  status.textContent=error.message;
  const items=error.issues||[];
  issueList.replaceChildren();
  issues.hidden=!items.length;
  for(const item of items){
   const row=document.createElement('li'),button=document.createElement('button'),reason=document.createElement('span');
   button.type='button';
   button.textContent=item.path;
   button.title=item.path;
   button.disabled=!item.canOpen||!error.workspaceToken;
   button.onclick=()=>{
    if(!close())return;
    review({path:item.path,line:item.line,column:item.column,workspaceToken:error.workspaceToken});
   };
   reason.textContent=item.line>1?`${item.reason} · 预览第 ${item.line} 行`:item.reason;
   row.append(button,reason);
   issueList.append(row);
  }
  if(error.issueCount>items.length){
   const more=document.createElement('li');
   more.textContent=`另有 ${error.issueCount-items.length} 份文稿，请重新预览以缩小范围。`;
   issueList.append(more);
  }
  updateButtons();
 }
 function invalidate(){issues.hidden=true;issueList.replaceChildren();if(busy==='preview')busy='';plan=null;generation++;detailGeneration++;selected.clear();files.replaceChildren();all.checked=false;all.indeterminate=false;detail=null;dialog.querySelector('[data-before]').textContent='';dialog.querySelector('[data-after]').textContent='';dialog.querySelector('[data-path]').textContent='选择文件查看修改';dialog.querySelector('[data-change-count]').textContent='';updateButtons();}
 function selectedStatus(){if(!plan)return;const chosen=plan.files.filter(file=>selected.has(file.path));status.textContent=`选择 ${chosen.length} / ${plan.files.length} 个文件 · ${chosen.reduce((n,file)=>n+file.count,0)} 处修改`;all.checked=chosen.length===plan.files.length&&!!chosen.length;all.indeterminate=chosen.length>0&&chosen.length<plan.files.length;updateButtons();}
 function paint(){
  if(!detail)return;const before=decodeSource(detail.before).text,after=decodeSource(detail.after).text,changes=detail.changes||[],change=changes[changeIndex];
  dialog.querySelector('[data-change-count]').textContent=change?`${changeIndex+1} / ${changes.length}`:'';
  if(!change)return;let delta=0;for(let i=0;i<changeIndex;i++)delta+=changes[i].insert.length-(changes[i].to-changes[i].from);
  const render=(node,text,from,to)=>{const start=Math.max(0,from-800),end=Math.min(text.length,Math.max(to,from)+1600),limit=Math.min(end,start+20000),mark=document.createElement('mark');node.replaceChildren();node.append(document.createTextNode((start?'…\n':'')+text.slice(start,from)));mark.textContent=text.slice(from,Math.min(to,limit))||'∅';node.append(mark,document.createTextNode(text.slice(Math.min(to,limit),limit)+(limit<text.length?'\n…':'')));};
  render(dialog.querySelector('[data-before]'),before,change.from,change.to);render(dialog.querySelector('[data-after]'),after,change.from+delta,change.from+delta+change.insert.length);
 }
 async function inspect(file){if(!plan||busy==='apply')return;const ticket=++detailGeneration;dialog.querySelector('[data-path]').textContent=file.path;dialog.querySelector('[data-before]').textContent='正在载入…';dialog.querySelector('[data-after]').textContent='';try{const result=await request({operation:'detail',planID:plan.planID,path:file.path});if(ticket!==detailGeneration||!dialog.open)return;detail=result;changeIndex=0;paint();}catch(error){if(ticket===detailGeneration)status.textContent=error.message;}}
 async function refresh(){
  if(composing||busy==='apply')return;invalidate();const ticket=generation;busy='preview';status.textContent='正在完整扫描并生成预览…';updateButtons();
  try{const result=await request({operation:'preview',...options,replacement:replace.value});if(ticket!==generation||!dialog.open)return;plan=result;selected=new Set(result.files.map(file=>file.path));canUndo=!!result.canUndo;undo.hidden=!canUndo;
   for(const file of result.files){const row=document.createElement('div');row.className='replacement-file';const check=document.createElement('input');check.type='checkbox';check.checked=true;check.setAttribute('aria-label','选择 '+file.path);check.onchange=()=>{if(check.checked)selected.add(file.path);else selected.delete(file.path);selectedStatus();};const button=document.createElement('button');button.type='button';button.textContent=file.path;button.title=file.path;button.onclick=()=>inspect(file);const count=document.createElement('small');count.textContent=`${file.count} 处${file.unsaved?' · 未保存':file.open?' · 已打开':''}`;button.append(count);row.append(check,button);files.append(row);}
   busy='';selectedStatus();if(result.files.length)inspect(result.files[0]);else status.textContent='没有需要修改的内容。';
  }catch(error){if(ticket!==generation||!dialog.open)return;busy='';showFailure(error);}
 }
 async function execute(revert=false){
  if(composing||busy||!dialog.open||(!revert&&(!plan||!selected.size)))return;
  busy='apply';status.textContent=revert?'正在撤销上次跨文件替换…':'正在校验文稿并应用替换…';updateButtons();
  try{const result=await request(revert?{operation:'undo'}:{operation:'apply',planID:plan.planID,paths:[...selected]});canUndo=!!result.canUndo;undo.hidden=!canUndo;applyUpdates(result.updates||[]);busy='';invalidate();status.textContent=revert?`已撤销 ${result.fileCount} 个文件的替换。`:`已替换 ${result.fileCount} 个文件 · ${result.count} 处修改。`;onComplete(canUndo);}
  catch(error){busy='';invalidate();showFailure(error);}
 }
 function close(){if(composing||busy==='apply')return false;generation++;detailGeneration++;busy='';dialog.close();request({operation:'discard'}).catch(()=>{});onOpenChange(false);restoreEditorFocus(getView());return true;}
 replace.addEventListener('compositionstart',()=>{composing=true;updateButtons();});replace.addEventListener('compositionend',()=>{composing=false;invalidate();status.textContent='替换内容已变化，请重新预览。';});replace.addEventListener('input',()=>{if(composing)return;invalidate();status.textContent='替换内容已变化，请重新预览。';});
 all.onchange=()=>{if(!plan||busy||composing)return;selected=new Set(all.checked?plan.files.map(file=>file.path):[]);files.querySelectorAll('input').forEach(input=>input.checked=all.checked);selectedStatus();};
 preview.onclick=refresh;apply.onclick=()=>execute();undo.onclick=()=>execute(true);dialog.querySelector('[data-close]').onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 dialog.querySelector('[data-prev]').onclick=()=>{if(detail&&!composing){changeIndex=(changeIndex+detail.changes.length-1)%detail.changes.length;paint();}};dialog.querySelector('[data-next]').onclick=()=>{if(detail&&!composing){changeIndex=(changeIndex+1)%detail.changes.length;paint();}};
 return {open(config,replacement='',undoOnly=false){if(!getView()||isComposing(getView())||document.querySelector('dialog[open]'))return;options={...config};composing=false;busy='';invalidate();replace.value=replacement;dialog.querySelector('[data-query]').textContent=`查找：${config.query||''}${config.regularExpression?' · 正则表达式':''}`;undo.hidden=!canUndo;onOpenChange(true);dialog.showModal();dialog.querySelector('[data-close]').focus();if(undoOnly)execute(true);else refresh();},isOpen:()=>dialog.open,action(name){if(name==='undo'||name==='redo')document.execCommand(name);}};
}
