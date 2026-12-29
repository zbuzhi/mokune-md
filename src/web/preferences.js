import {restoreEditorFocus} from './editor-focus.js';
import {createInputHistory} from './input-history.mjs';
import {populatePDFScales} from './export-layout.mjs';
export function createPreferences({settings,persist,onChange,getView,isComposing,keybindings,onComposition=()=>{},onClose=()=>{}}){
 const dialog=document.createElement('dialog');dialog.id='preferences';dialog.setAttribute('aria-labelledby','preferences-title');dialog.innerHTML='<header><div><h2 id="preferences-title">编辑设置</h2></div><button id="preferences-close" aria-label="关闭设置">×</button></header><input id="preferences-search" type="search" aria-label="搜索设置" placeholder="搜索设置…" autocomplete="off" spellcheck="false" maxlength="100"><p id="preferences-empty" role="status" hidden>没有匹配的设置。</p><div class="preference-rows"><h3 class="preference-section" data-category="saving">保存与恢复</h3><label><span>自动保存<small>关闭后手动保存；恢复草稿仍会保留</small></span><input id="auto-save" type="checkbox" data-preference="autoSave"></label><label><span>记住文稿位置<small>重新打开时恢复光标与滚动位置</small></span><input type="checkbox" data-preference="rememberPosition"></label><label><span>启动时恢复上次会话<small>恢复全部标签、顺序与当前文稿；未保存草稿仍受保护</small></span><input type="checkbox" data-preference="resumeLastDocument"></label><h3 class="preference-section" data-category="editing">编辑与输入</h3><label><span>自动折行<small>只改变显示，不添加换行字符</small></span><input type="checkbox" data-preference="softWrap"></label><label><span>打字机滚动<small>输入提交后，让当前行保持在视野中央</small></span><input type="checkbox" data-preference="typewriter"></label><label><span>缩进宽度<small>用于 Tab 编辑与代码显示</small></span><select data-preference="tabSize"><option value="2">2 空格</option><option value="4">4 空格</option><option value="8">8 空格</option></select></label><label><span>英文拼写检查<small>本机词典；错词右键查看建议，不自动改写中文</small></span><input type="checkbox" data-preference="spellCheck"></label><label data-spell-language><span>拼写词典<small>仅检查正文；跳过代码、链接目标与公式</small></span><select data-preference="spellLanguage"><option value="en_US">英语（美式）</option><option value="en_GB">英语（英式）</option></select></label><h3 class="preference-section" data-category="shortcuts">快捷键</h3><div data-keybindings></div><h3 class="preference-section" data-category="export">导出排版</h3><label><span>纸张<small>PDF 与 HTML 打印使用相同排版</small></span><select data-preference="exportPaper"><option value="a4">A4</option><option value="letter">US Letter</option></select></label><label><span>方向</span><select data-preference="exportOrientation"><option value="portrait">纵向</option><option value="landscape">横向</option></select></label><label><span>页边距<small>纸张四边的留白</small></span><select data-preference="exportMargin"><option value="10">10 mm · 紧凑</option><option value="14">14 mm · 标准</option><option value="20">20 mm · 宽松</option><option value="25">25 mm · 宽边</option></select></label><label><span>PDF 缩放<small>影响打印和直接保存的 PDF</small></span><select data-preference="exportScale"></select></label><label><span>浅色打印<small>PDF 与 HTML 打印采用白底</small></span><input type="checkbox" data-preference="exportLightPrint"></label><label><span>打印标题与页码<small>页眉显示标题，页脚显示页码</small></span><input type="checkbox" data-preference="exportRunningMarks"></label></div><footer>主题、字体与正文宽度仍在右上角的“外观与主题”。</footer>';document.body.append(dialog);
 populatePDFScales(dialog.querySelector('[data-preference=exportScale]'));
 if(keybindings)dialog.querySelector('[data-keybindings]').append(keybindings.root);
 const search=dialog.querySelector('#preferences-search');
 const filter=dialog.querySelector('[aria-label="筛选快捷键"]');
 const histories=new Map([search,filter].filter(Boolean).map(input=>[input,createInputHistory(input)]));
 const rows=[...dialog.querySelector('.preference-rows').children];
 const aliases={
  autoSave:'autosave 保存',rememberPosition:'position 光标',resumeLastDocument:'session 恢复标签',
  softWrap:'wrap 换行',typewriter:'typewriter 居中',tabSize:'indent tab 缩进',
  spellCheck:'spellcheck 拼写纠错',spellLanguage:'dictionary 词典 美式 英式',
  exportPaper:'paper pdf html a4 letter',exportOrientation:'orientation 横向 纵向',
  exportMargin:'margin pdf 边距',exportScale:'scale pdf 缩放 纸宽 一页',exportLightPrint:'print 浅色 白底',exportRunningMarks:'打印 标题 页码 页眉 页脚'
 };
 const normalize=value=>value.normalize('NFKC').toLocaleLowerCase();
 const sections=new Map(rows.filter(row=>row.matches('h3')).map(row=>[row.dataset.category,row]));
 let composing=false,generation=0,timer;
 const controls='button:not(:disabled),input:not(:disabled),select:not(:disabled),summary';
 function visibleControls(){
  return [...dialog.querySelectorAll(controls)].filter(control=>{
   const closed=control.closest('details:not([open])');
   return control.tabIndex>=0&&control.getClientRects().length&&(!closed||control===closed.querySelector('summary'));
  });
 }
 // Keep all settings reachable even when the system tabs through text fields only.
 dialog.addEventListener('keydown',event=>{
  if(event.key!=='Tab'||event.altKey||event.metaKey||event.ctrlKey||composing||event.isComposing||event.keyCode===229)return;
  const items=visibleControls(),index=items.indexOf(document.activeElement),last=items.length-1;
  const target=event.shiftKey?(index<1?last:index-1):(index===last?0:index+1);
  if(items[target]){event.preventDefault();items[target].focus();}
 });
 function applyFilter(){
  const words=normalize(search.value).trim().split(/\s+/).filter(Boolean);
  let heading,visible=0;
  for(const row of rows){
   if(row.matches('h3')){heading=row;heading.hidden=true;continue;}
   const key=row.querySelector('[data-preference]')?.dataset.preference;
   const name=key?row.textContent:'自定义快捷键 shortcut keybindings 改键';
   const text=normalize([heading?.textContent,name,aliases[key]].join(' '));
   row.hidden=(key==='spellLanguage'&&!settings.spellCheck)||!words.every(word=>text.includes(word));
   if(!row.hidden){if(heading)heading.hidden=false;visible++;}
  }
  dialog.querySelector('#preferences-empty').hidden=visible>0;
 }
 function sync(){
  dialog.querySelectorAll('[data-preference]').forEach(input=>{
   if(input.type==='checkbox')input.checked=!!settings[input.dataset.preference];
   else input.value=settings[input.dataset.preference];
  });
  applyFilter();
 }
 function close(){if(composing||isComposing(getView()))return false;keybindings?.close();dialog.close();restoreEditorFocus(getView());onClose();return true;}
 dialog.querySelector('#preferences-close').onclick=close;
 dialog.addEventListener('cancel',event=>{
  event.preventDefault();
  if(composing||isComposing(getView()))return;
  if(search.value&&document.activeElement===search){
   search.value='';
   histories.get(search).reset();
   applyFilter();
  }else close();
 });
 search.addEventListener('input',()=>{if(!composing)applyFilter();});
 search.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||composing||event.isComposing||event.keyCode===229)return;
  const first=rows.find(row=>!row.hidden&&!row.matches('h3'));
  if(first){event.preventDefault();first.querySelector('input,select,summary')?.focus();}
 });
 dialog.addEventListener('compositionstart',()=>{generation++;clearTimeout(timer);composing=true;onComposition(true);});
 dialog.addEventListener('compositionend',()=>{const epoch=generation;clearTimeout(timer);timer=setTimeout(()=>{if(epoch!==generation)return;composing=false;onComposition(false);applyFilter();},40);});
 dialog.querySelectorAll('[data-preference]').forEach(input=>input.addEventListener('change',()=>{if(composing)return;settings[input.dataset.preference]=input.type==='checkbox'?input.checked:['tabSize','exportMargin'].includes(input.dataset.preference)?Number(input.value):input.value;persist();sync();onChange();}));
 return {
  close,isOpen:()=>dialog.open,
  action(name){if(!composing)histories.get(document.activeElement)?.command(name);},
  open(category){
   if(!getView()||isComposing(getView())||document.querySelector('dialog[open]')&&!dialog.open)return;
   const section=sections.get(category);
   const initial=!dialog.open;
   if(initial||section)search.value='';
   if(initial){
    dialog.showModal();
    dialog.querySelector('.preference-rows').scrollTop=0;
   }
   sync();
   keybindings?.refresh();
   if(section){
    if(category==='shortcuts'&&keybindings)keybindings.focusFilter();
    else{
     section.scrollIntoView({block:'start'});
     section.nextElementSibling?.querySelector(controls)?.focus({preventScroll:true});
    }
   }else{
    search.focus();
    search.select();
   }
   for(const history of histories.values())history.reset();
  }
 };
}
