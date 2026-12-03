import {restoreEditorFocus} from './editor-focus.js';
import {createSearchHistory} from './search-history.mjs';

export function createWorkspaceSearch({search,openResult,openFolder,getView,isComposing,copyLocation,previewReplacement,undoReplacement,cancelExport,canOpen=()=>true,cancel=()=>{}}){
 const root=document.createElement('dialog');
 root.id='workspace-search';
 root.setAttribute('aria-labelledby','workspace-search-title');
 root.innerHTML='<header class="workspace-search-header"><div><h2 id="workspace-search-title">全局查找</h2><p data-scope>当前文件夹</p></div><button class="icon-button" data-history aria-label="搜索历史" title="搜索历史（⌥↓）" aria-haspopup="dialog" aria-controls="workspace-search-history" aria-expanded="false">◷</button><button class="icon-button" data-refresh aria-label="刷新搜索结果" title="刷新搜索结果">↻</button><button class="icon-button" data-close aria-label="关闭全局查找">×</button></header><div id="workspace-search-history" class="workspace-search-history" role="dialog" aria-label="搜索历史" hidden></div><label class="workspace-search-field workspace-search-query"><span>查找内容</span><input type="search" id="workspace-search-input" aria-label="全局查找内容" placeholder="在文件夹中搜索…" autocomplete="off" spellcheck="false" maxlength="200"></label><div class="workspace-search-options" role="group" aria-label="查找选项"><button data-case aria-label="区分大小写" aria-pressed="false" title="区分大小写">Aa</button><button data-word aria-label="全词匹配" aria-pressed="false" title="全词匹配：字母、数字、汉字和下划线视为词的一部分">整词</button><button data-regexp aria-label="正则表达式" aria-pressed="false" title="正则表达式">.*</button><span>⌘⇧F</span></div><details class="workspace-search-rules"><summary>搜索范围</summary><label class="workspace-search-field workspace-search-path"><span>文件范围</span><input type="search" aria-label="筛选文件路径" placeholder="文件名或路径，如 docs/" autocomplete="off" spellcheck="false" maxlength="500"></label><label class="workspace-search-field"><span>包含文件</span><input type="text" aria-label="包含文件规则" placeholder="如 **/*.md, docs/**" maxlength="2000" spellcheck="false"></label><label class="workspace-search-field"><span>排除文件或目录</span><input type="text" aria-label="排除文件规则" placeholder="如 **/archive/**, *.bak.md" maxlength="2000" spellcheck="false"></label><p>支持 *、**、?，多条用逗号分隔。目录可写 archive/。</p></details><details class="workspace-search-replace"><summary>跨文件替换</summary><label class="workspace-search-field"><span>替换为（留空表示删除）</span><textarea aria-label="替换内容" rows="2" maxlength="10000" spellcheck="false"></textarea></label><button data-replace-preview>预览替换…</button></details><button data-undo-replacement class="workspace-search-undo" hidden>撤销上次跨文件替换</button><p class="workspace-search-status" role="status" aria-live="polite"></p><button class="workspace-search-open" data-open-folder hidden>打开文件夹… <kbd>⌘⇧O</kbd></button><div class="workspace-search-results" role="region" aria-label="搜索结果" aria-busy="false"></div><nav class="workspace-search-pages" aria-label="搜索结果分页" hidden><button data-previous aria-label="上一页搜索结果">‹ 上一页</button><span data-page></span><button data-next aria-label="继续查找">继续查找 ›</button></nav><footer title="搜索当前文件夹及子文件夹中的 .md、.markdown、.txt，含已打开文稿的未保存内容。">包含未保存修改</footer>';
 const exportProgress=document.createElement('div');
 exportProgress.className='workspace-search-export-progress';
 exportProgress.hidden=true;
 exportProgress.innerHTML='<span role="status"></span><button type="button">取消导出</button>';
 root.append(exportProgress);
 const exportMessage=exportProgress.querySelector('span'),exportCancel=exportProgress.querySelector('button');
 exportCancel.onclick=()=>{input.focus({preventScroll:true});cancelExport?.();};
 document.body.append(root);
 const input=root.querySelector('#workspace-search-input'),path=root.querySelector('[aria-label="筛选文件路径"]'),status=root.querySelector('[role=status]'),results=root.querySelector('.workspace-search-results'),scope=root.querySelector('[data-scope]'),folderButton=root.querySelector('[data-open-folder]'),include=root.querySelector('[aria-label="包含文件规则"]'),exclude=root.querySelector('[aria-label="排除文件规则"]');
 const replacement=root.querySelector('[aria-label="替换内容"]'),replaceDetails=root.querySelector('.workspace-search-replace');
 const rules=root.querySelector('.workspace-search-rules'),filters=document.createElement('div');
 filters.className='workspace-search-filters';filters.setAttribute('role','group');filters.setAttribute('aria-label','生效的搜索筛选');filters.hidden=true;rules.after(filters);
 status.id='workspace-search-status';
 const history=createSearchHistory(),historyPanel=root.querySelector('.workspace-search-history'),historyButton=root.querySelector('[data-history]'),refreshButton=root.querySelector('[data-refresh]'),paging=root.querySelector('.workspace-search-pages'),previous=root.querySelector('[data-previous]'),next=root.querySelector('[data-next]');
 let generation=0,timer,historyTimer,token=null,workspaceID,caseSensitive=false,wholeWord=false,regularExpression=false,panelComposing=false,rows=[],active=-1,pendingSearch=false,busy=false,clientID='',pages=[],pageIndex=-1,continuation,historyCandidate;
 function setBusy(value){busy=value;results.setAttribute('aria-busy',String(value));refreshButton.disabled=false;refreshButton.textContent=value?'■':'↻';refreshButton.setAttribute('aria-label',value?'停止搜索':'刷新搜索结果');refreshButton.title=value?'停止搜索':'刷新搜索结果';updatePaging();}
 function updatePaging(){paging.hidden=pages.length<=1&&!continuation?.hasMore;previous.disabled=busy||pageIndex<=0;next.disabled=busy||pageIndex>=pages.length-1&&!continuation?.hasMore;next.textContent=pageIndex<pages.length-1?'下一页 ›':'继续查找 ›';next.setAttribute('aria-label',pageIndex<pages.length-1?'下一页搜索结果':'继续查找');root.querySelector('[data-page]').textContent=`第 ${Math.max(1,pageIndex+1)} 页`;}
 function remember(){clearTimeout(historyTimer);const value=options();if(historyCandidate===JSON.stringify(value))history.record(workspaceID,value);}
 function closeHistory(focus=false){historyPanel.hidden=true;historyButton.setAttribute('aria-expanded','false');if(focus)input.focus();}
 function showHistory(focusPin){
  if(panelComposing||!permitted())return;
  historyPanel.replaceChildren();historyPanel.hidden=false;historyButton.setAttribute('aria-expanded','true');
  const heading=document.createElement('div');heading.className='search-history-heading';heading.textContent='搜索历史';const close=document.createElement('button');close.textContent='×';close.setAttribute('aria-label','关闭搜索历史');close.onclick=()=>closeHistory(true);heading.append(close);historyPanel.append(heading);
  const list=document.createElement('div');list.className='search-history-list';const items=history.list(workspaceID);
  if(!items.length){const empty=document.createElement('p');empty.textContent='暂无搜索历史';list.append(empty);}
  let pinToFocus;
  for(const item of items){
   const row=document.createElement('div');row.className='search-history-row';
   const restore=document.createElement('button');restore.className='search-history-restore';
   const name=document.createElement('strong');name.textContent=item.options.query;
   const detail=document.createElement('span'),o=item.options;
   detail.textContent=[o.caseSensitive?'区分大小写':'',o.wholeWord?'整词':'',o.regularExpression?'正则':'',o.pathFilter,o.include?`包含 ${o.include}`:'',o.exclude?`排除 ${o.exclude}`:''].filter(Boolean).join(' · ');
   restore.title=[name.textContent,detail.textContent].filter(Boolean).join(' · ');restore.append(name,detail);
   restore.onclick=()=>{input.value=o.query;path.value=o.pathFilter;include.value=o.include;exclude.value=o.exclude;caseSensitive=o.caseSensitive;wholeWord=o.wholeWord;regularExpression=o.regularExpression;for(const [key,value] of [['case',caseSensitive],['word',wholeWord],['regexp',regularExpression]])root.querySelector(`[data-${key}]`).setAttribute('aria-pressed',String(value));closeHistory(true);schedule(0);};
   const pin=document.createElement('button');pin.className='search-history-pin';pin.textContent=item.pinned?'★':'☆';
   pin.title=item.pinned?'取消固定':'固定搜索';pin.setAttribute('aria-label',`固定搜索 ${o.query}`);pin.setAttribute('aria-pressed',String(!!item.pinned));
   pin.onclick=()=>{if(history.togglePin(workspaceID,item.id))showHistory(item.id);else historyPanel.querySelector('[role=status]').textContent='最多固定 8 条搜索。';};
   if(item.id===focusPin)pinToFocus=pin;
   const remove=document.createElement('button');remove.textContent='×';remove.className='search-history-remove';remove.setAttribute('aria-label',`删除历史：${o.query}`);
   remove.onclick=()=>{clearTimeout(historyTimer);history.remove(workspaceID,item.id);showHistory();historyPanel.querySelector('button')?.focus();};
   row.append(restore,pin,remove);list.append(row);
  }
  const feedback=document.createElement('p');feedback.className='search-history-feedback';feedback.setAttribute('role','status');list.append(feedback);
  historyPanel.append(list);if(items.length){const clear=document.createElement('button');clear.className='search-history-clear';clear.textContent='清空当前文件夹历史';clear.onclick=()=>{clearTimeout(historyTimer);history.clear(workspaceID);showHistory();historyPanel.querySelector('button')?.focus();};historyPanel.append(clear);}
  pinToFocus?.focus();
 }
 historyButton.onclick=()=>{if(historyPanel.hidden)showHistory();else closeHistory();};
 historyPanel.addEventListener('keydown',event=>{if(event.isComposing)return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeHistory(true);}else if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();event.stopPropagation();const buttons=[...historyPanel.querySelectorAll('button')],at=buttons.indexOf(document.activeElement);buttons[(at+(event.key==='ArrowDown'?1:buttons.length-1)+buttons.length)%buttons.length]?.focus();}});
 document.addEventListener('pointerdown',event=>{if(!historyPanel.hidden&&!historyPanel.contains(event.target)&&!historyButton.contains(event.target))closeHistory();});
 function permitted(){return canOpen()&&!!getView()&&!isComposing(getView())&&(!document.querySelector('dialog[open]')||root.open);}
 function invalidate(){historyCandidate=undefined;if(busy)cancel({clientID});generation++;clearTimeout(timer);clearTimeout(historyTimer);pages=[];pageIndex=-1;continuation=undefined;rows=[];active=-1;results.replaceChildren();setBusy(false);}
 function select(index){active=index;rows.forEach((row,i)=>{if(i===index)row.button.setAttribute('aria-current','true');else row.button.removeAttribute('aria-current');});}
 function close(focus=true){
  if(!root.open||panelComposing||isComposing(getView()))return false;
  savePageView();
  if(busy){cancel({clientID});generation++;}
  clearTimeout(timer);
  setBusy(false);
  closeHistory();
  root.close();
  if(focus)restoreEditorFocus(getView());
  return true;
 }
 function choose(index,preview=false){
  if(!permitted()||panelComposing||!rows[index])return;
  const item=rows[index].item;
  select(index);
  remember();
  if(close())openResult(item,preview);
 }
 function open(focus=true){
  if(!permitted()||panelComposing)return;
  if(!root.open)root.showModal();
  if(focus){input.focus();input.select();}
  if(!rows.length&&!busy)schedule(0);
 }
 function savePageView(){const page=pages[pageIndex];if(page){page.scrollTop=results.scrollTop;page.scrollLeft=results.scrollLeft;page.collapsed=[...results.querySelectorAll('details')].filter(group=>!group.open).map(group=>group.dataset.path);page.active=active;}}
 function render(response){
  results.replaceChildren();rows=[];active=-1;
  const groups=new Map();
  for(const item of response.items||[]){let group=groups.get(item.path);if(!group){group=[];groups.set(item.path,group);}group.push({...item,workspaceToken:response.token});}
  for(const [filePath,matches] of groups){
   const group=document.createElement('details');group.open=!response.collapsed?.includes(filePath);group.dataset.path=filePath;group.className='workspace-search-group';
   const summary=document.createElement('summary'),name=document.createElement('strong'),count=document.createElement('span');name.textContent=filePath;name.title=filePath;count.textContent=matches.length;count.title='当前页匹配次数';summary.setAttribute('aria-label',`${filePath}，本页 ${matches.length} 处匹配`);summary.append(name,count);group.append(summary);
   for(const item of matches){
    const row=document.createElement('div');row.className='workspace-search-row';
    const position=`${item.path}:${item.line}:${item.column||1}`;
    const button=document.createElement('button');button.type='button';button.className='workspace-search-result';
    button.title=[position+(item.unsaved?' · 未保存内容':''),item.context??item.snippet].filter(Boolean).join('\n');
    const location=document.createElement('span');location.className='search-result-line';location.textContent=item.line+':'+(item.column||1);
    const snippet=document.createElement('span');snippet.className='search-result-snippet';const text=String(item.snippet||''),start=Number(item.matchStart),length=Number(item.matchLength);
    if(Number.isInteger(start)&&start>=0&&length>=0&&start+length<=text.length){const mark=document.createElement('mark');mark.textContent=length?text.slice(start,start+length):'▏';if(!length)mark.title='零长度匹配';snippet.append(document.createTextNode(text.slice(0,start)),mark,document.createTextNode(text.slice(start+length)));}else snippet.textContent=text;
    const fullLocation=`${item.path}，第 ${item.line} 行，第 ${item.column||1} 列`;
    button.setAttribute('aria-label',[fullLocation,item.unsaved?'未保存内容':'',text].filter(Boolean).join('，'));
    button.append(location,snippet);if(item.unsaved){const badge=document.createElement('span');badge.className='search-result-unsaved';badge.textContent='未保存';button.append(badge);}
    const copy=document.createElement('button');copy.type='button';copy.className='search-result-copy';copy.title='复制匹配位置';copy.setAttribute('aria-label',`复制匹配位置 ${position}`);
    copy.innerHTML='<svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 4V3.5c0-.55-.45-1-1-1h-6c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1H4"/></svg>';
    copy.onclick=async()=>{
     if(!permitted()||panelComposing)return;
     let message;
     try{await copyLocation(position);message=`已复制 ${position}`;}catch{message='复制位置失败，请重试。';}
     if(root.open&&row.isConnected&&!busy)status.textContent=message;
    };
    const preview=document.createElement('button');preview.type='button';preview.className='search-result-preview';
    preview.title='在预览标签中打开 · ⌥Enter';preview.setAttribute('aria-label',`预览匹配 ${position}`);
    preview.innerHTML='<svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor"><path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4-6.5-4-6.5-4Z"/><circle cx="8" cy="8" r="1.6"/></svg>';
    const index=rows.length;rows.push({button,item});button.onclick=()=>choose(index);button.onfocus=()=>select(index);preview.onclick=()=>choose(index,true);row.append(button,copy,preview);group.append(row);
   }
   results.append(group);
  }
  let message=rows.length?`${groups.size} 个文件 · ${rows.length} 处匹配`:'没有匹配内容';
  if(response.hasMore||pages.length>1)message=`已找到 ${continuation?.found??response.found??rows.length} 处 · 本页 ${rows.length} 处`;
  if(response.stopped)message='已停止 · '+(rows.length?`${rows.length} 处匹配`:'可继续查找');
  if(response.truncated)message+=`。结果不完整：${response.skipped?`${response.skipped} 个文件未扫描（超过 20 MB、编码或读取问题）`:'达到索引上限或部分目录无法读取'}。`;
  if(response.warning)message+=' '+response.warning;
  if(pageIndex>=0&&(pages.length>1||continuation?.hasMore)){
   message+=` · 第 ${pageIndex+1} 页`+(continuation?.hasMore?'':`，共 ${pages.length} 页`);
  }
  status.textContent=message;
  results.scrollTop=response.scrollTop||0;
  results.scrollLeft=response.scrollLeft||0;
  if(response.active>=0&&response.active<rows.length)select(response.active);
  updatePaging();
 }
 async function fetchPage(forceRefresh=false){
  if(!root.open)return;
  if(panelComposing||!permitted()){pendingSearch=true;return;}
  pendingSearch=false;
  if(token===null){status.textContent='先打开文件夹，再查找全部文稿。';folderButton.hidden=false;return;}
  if(!input.value){status.textContent='输入文字，查找当前文件夹及子文件夹中的文稿。';return;}
  savePageView();const ticket=generation;clientID=`search-${Date.now()}-${generation}-${pages.length}`;status.textContent='正在查找…';setBusy(true);
  try{
   const response=await search({...options(),clientID,...(continuation?.sessionID?{sessionID:continuation.sessionID}:{}),...(forceRefresh?{forceRefresh:true}:{})});
   if(ticket!==generation||!root.open||response.cancelled)return;
   continuation=response;historyCandidate=JSON.stringify(options());
   if(response.items?.length){pages.push(response);pageIndex=pages.length-1;}else if(pageIndex>=0)pages[pageIndex]={...pages[pageIndex],...response,items:pages[pageIndex].items};
   render(pages[pageIndex]||response);
   if(!response.stopped&&!response.warning)historyTimer=setTimeout(()=>{if(ticket===generation)remember();},800);
  }catch(error){
   if(ticket!==generation||!root.open)return;
   if(error.errorKind==='pattern'){
    input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',status.id);
    status.textContent=patternError(input.value,error.message);
   }else status.textContent=error.message;
   if(error.stale){invalidate();timer=setTimeout(()=>fetchPage(),0);}
  }
  finally{if(ticket===generation)setBusy(false);}
 }
 function syncFilters(){
  const values=[path.value.trim(),include.value,exclude.value],key=JSON.stringify(values);
  if(filters.dataset.values===key)return;
  filters.dataset.values=key;
  const chips=[];
  for(const [field,label,entries] of [[path,'路径',[values[0]].filter(Boolean)],[include,'包含',splitRules(values[1])],[exclude,'排除',splitRules(values[2])]]){
   entries.forEach((value,index)=>{
    const chip=document.createElement('button');chip.type='button';
    const text=document.createElement('span');text.textContent=`${label} ${value}`;
    const cross=document.createElement('span');cross.textContent='×';cross.setAttribute('aria-hidden','true');chip.append(text,cross);
    chip.title=`清除${label} ${value}`;chip.setAttribute('aria-label',chip.title);
    const at=chips.length;
    chip.onclick=()=>{if(panelComposing)return;field.value=entries.filter((_,i)=>i!==index).join(', ');schedule(0);(filters.children[at]||filters.children[at-1]||input).focus();};
    chips.push(chip);
   });
  }
  rules.dataset.active=String(!!chips.length);filters.replaceChildren(...chips);filters.hidden=!chips.length;
 }
 function schedule(delay=180,forceRefresh=false){invalidate();syncFilters();input.removeAttribute('aria-invalid');input.removeAttribute('aria-describedby');if(root.open){if(token===null){status.textContent='先打开文件夹，再查找全部文稿。';return;}status.textContent=input.value?'正在查找…':'输入文字，查找当前文件夹及子文件夹中的文稿。';timer=setTimeout(()=>fetchPage(forceRefresh),delay);}}
 previous.onclick=()=>{
  if(busy||panelComposing||pageIndex<=0)return;
  input.focus({preventScroll:true});savePageView();render(pages[--pageIndex]);
 };
 next.onclick=()=>{
  if(busy||panelComposing)return;
  input.focus({preventScroll:true});
  if(pageIndex<pages.length-1){savePageView();render(pages[++pageIndex]);}
  else if(continuation?.hasMore)fetchPage();
 };
 function options(){return {query:input.value,caseSensitive,wholeWord,regularExpression,pathFilter:path.value,include:include.value,exclude:exclude.value};}
 for(const field of [input,path,include,exclude]){
  field.addEventListener('compositionstart',()=>{panelComposing=true;invalidate();});
  field.addEventListener('compositionend',()=>{panelComposing=false;schedule();});
  field.addEventListener('input',()=>{if(!panelComposing)schedule();});
 }
 root.addEventListener('keydown',event=>{
  if(panelComposing||event.isComposing||event.keyCode===229)return;
  if(event.target===replacement&&event.key!=='Escape')return;
  if(event.altKey&&event.key==='ArrowDown'){event.preventDefault();showHistory();historyPanel.querySelector('.search-history-restore')?.focus();return;}
  if(event.key==='Escape'){event.preventDefault();if(historyPanel.hidden)close();else closeHistory(true);return;}
  if(event.altKey&&!event.metaKey&&!event.ctrlKey&&['PageUp','PageDown'].includes(event.key)){
   event.preventDefault();
   const button=event.key==='PageUp'?previous:next;
   if(!paging.hidden&&!button.disabled){button.click();input.focus({preventScroll:true});}
   return;
  }
  if(event.altKey&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&event.key==='Enter'&&historyPanel.hidden&&(event.target===input||event.target.matches('.workspace-search-result'))){
   event.preventDefault();
   const index=rows[active]?.button.closest('details').open?active:rows.findIndex(row=>row.button.closest('details').open);
   if(index>=0)choose(index,true);
   return;
  }
  if(event.metaKey||event.ctrlKey||event.altKey)return;
  const navigate=['ArrowDown','ArrowUp'].includes(event.key)&&rows.length;
  const submit=event.key==='Enter'&&event.target.matches('input');
  if(!navigate&&!submit)return;
  const visible=rows.flatMap((row,i)=>row.button.closest('details').open?[i]:[]);
  if(navigate&&visible.length){
   event.preventDefault();
   const at=visible.indexOf(active),forward=event.key==='ArrowDown';
   const index=at<0?(forward?0:visible.length-1):(at+(forward?1:visible.length-1))%visible.length;
   rows[visible[index]].button.focus();
  }
  if(submit){
   event.preventDefault();
   if(event.target!==input){if(!busy)schedule(0);return;}
   if(input.value)remember();
   if(visible.length)choose(visible.includes(active)?active:visible[0]);
   else if(!rows.length&&!busy)schedule(0);
  }
 });
 for(const [selector,key] of [['[data-case]','case'],['[data-word]','word'],['[data-regexp]','regexp']])root.querySelector(selector).onclick=event=>{if(panelComposing)return;if(key==='case')caseSensitive=!caseSensitive;else if(key==='word')wholeWord=!wholeWord;else regularExpression=!regularExpression;event.currentTarget.setAttribute('aria-pressed',String(key==='case'?caseSensitive:key==='word'?wholeWord:regularExpression));schedule(0);};
 root.querySelector('[data-replace-preview]').onclick=()=>{if(permitted()&&!panelComposing&&input.value){const config=options(),text=replacement.value;if(close(false))previewReplacement(config,text);}else if(!input.value){status.textContent='先输入查找内容，再预览替换。';input.focus();}};root.querySelector('[data-undo-replacement]').onclick=()=>{if(permitted()&&!panelComposing&&close(false))undoReplacement();};replacement.addEventListener('compositionstart',()=>panelComposing=true);replacement.addEventListener('compositionend',()=>setTimeout(()=>panelComposing=false,40));
 refreshButton.onclick=()=>{if(busy){cancel({clientID});status.textContent='正在停止…';refreshButton.disabled=true;}else schedule(0,true);};folderButton.onclick=openFolder;
 root.querySelector('[data-close]').onclick=()=>close();
 root.addEventListener('cancel',event=>{event.preventDefault();if(historyPanel.hidden)close();else closeHistory(true);});
 return {open,close,isOpen:()=>root.open,setExportProgress(message,busy,cancelling){
  if(!busy&&exportProgress.contains(document.activeElement)&&root.open)input.focus({preventScroll:true});
  exportProgress.hidden=!busy;
  exportCancel.disabled=!!cancelling;
  if(exportMessage.textContent!==message)exportMessage.textContent=message;
 },openReplacement(){if(!permitted()||panelComposing)return;open(false);replaceDetails.open=true;replacement.focus();},setCanUndo(value){root.querySelector('[data-undo-replacement]').hidden=!value;},options,progress(payload){if(busy&&payload.clientID===clientID&&payload.token===token)status.textContent=payload.phase==='indexing'?`正在索引 · ${payload.scanned} 份文稿`:`${payload.phase==='filtering'?'正在筛选':'正在查找'} · ${payload.scanned} / ${payload.total} 份文稿`;},refresh:()=>schedule(0),changed(){if(input.value&&(root.open||rows.length||continuation))schedule(300);},flush(){if(pendingSearch)schedule(0);},setWorkspace(payload){
  const changed=token!==payload.token;token=payload.token;workspaceID=payload.workspaceID||payload.token;historyButton.disabled=token===null;if(changed)closeHistory();scope.textContent=payload.name||'当前文件夹';scope.title=payload.name||'';folderButton.hidden=token!==null;
  if(changed||payload.invalidate){invalidate();if(root.open)schedule(0);}
 }};
}

const splitRules=value=>value.split(/[,\n]/).map(rule=>rule.trim()).filter(Boolean);

function patternError(pattern,fallback){
 // The Mac search engine decides validity. Use the browser only to explain common syntax errors.
 try{new RegExp(pattern,'u');}catch(error){
  const reasons=[['Unterminated character class','字符组缺少右方括号 ]。'],['Unterminated group','分组缺少右括号 )。'],["Unmatched ')'",'存在多余的右括号 )。'],['Nothing to repeat','量词前缺少可重复的内容。'],['Range out of order','范围的起点大于终点。'],['numbers out of order','量词范围的起点大于终点。'],['\\ at end of pattern','末尾的反斜杠缺少转义内容。']];
  const match=reasons.find(([reason])=>error.message.includes(reason));
  if(match)return `正则表达式无效：${match[1]}`;
 }
 return fallback;
}
