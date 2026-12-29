import {exportLayout,populatePDFScales,selectedPages} from './export-layout.mjs';
import {restoreEditorFocus} from './editor-focus.js';
import {createPDFViewport} from './pdf-viewport.js';

export function createExportPanel({getView,isComposing,getSettings,getName,hasChanges,isBusy,native,onExport,onPreview,onPage,cancelPreview}){
 const dialog=document.createElement('dialog');
 dialog.id='export-panel';dialog.setAttribute('aria-labelledby','export-panel-title');
 dialog.innerHTML=`<form><header>
   <div><h2 id="export-panel-title">导出文稿</h2><p data-name></p><p data-layout hidden></p></div>
   <label class="export-format"><select name="format" aria-label="导出格式"><option value="pdf">PDF</option><option value="html">HTML</option></select></label>
   <button type="button" data-close aria-label="关闭导出">×</button>
  </header>
  <div class="export-workspace">
   <section class="pdf-preview" aria-label="PDF 打印预览" hidden>
    <div class="pdf-canvas" tabindex="0" aria-label="预览页面，左右方向键翻页，空格缩放">
     <img alt="" hidden draggable="false">
     <div class="pdf-notice" aria-live="polite"><span></span><button type="button" data-retry hidden>重试</button></div>
    </div>
    <div class="pdf-pager">
     <button type="button" data-prev aria-label="上一页">‹</button>
     <input name="page" aria-label="预览页码" inputmode="numeric" autocomplete="off" maxlength="3">
     <span data-total></span>
     <button type="button" data-next aria-label="下一页">›</button>
     <button type="button" data-zoom aria-pressed="false">放大</button>
    </div>
   </section>
   <div id="export-settings" class="export-settings">
    <div class="export-fields">
     <div class="export-page-options"><label>纸张<select name="paper" aria-label="导出纸张"><option value="a4">A4</option><option value="letter">US Letter</option></select></label>
      <label>方向<select name="orientation" aria-label="导出方向"><option value="portrait">纵向</option><option value="landscape">横向</option></select></label>
      <label>页边距<select name="margin" aria-label="导出页边距"><option value="10">10 mm</option><option value="14">14 mm</option><option value="20">20 mm</option><option value="25">25 mm</option></select></label>
      <label>缩放<select name="scale" aria-label="PDF 缩放"></select></label>
      <label data-range hidden>页码<input name="pages" aria-label="保存或打印页码" placeholder="全部 · 如 1-3, 5" autocomplete="off" maxlength="1200" aria-describedby="pdf-range-hint"></label>
     </div>
    </div>
    <div class="export-print-options"><label><input type="checkbox" name="light">浅色打印</label>
      <label><input type="checkbox" name="running">标题与页码</label>
      <label data-selection hidden><input type="checkbox" name="selection">仅选中内容</label></div>
    <div class="export-running-preview" aria-label="页眉页脚预览" role="img" hidden><span data-preview-title></span><span>1 / …</span></div>
    <p id="pdf-range-hint" hidden></p><p class="export-panel-summary" role="status"></p>
   </div>
  </div>
  <footer>
   <button type="button" data-details aria-controls="export-settings" aria-expanded="false" hidden>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg><span>详细信息</span>
   </button>
   <button type="button" data-cancel>取消</button><button type="button" data-print hidden>打印…</button><button type="submit">导出…</button>
  </footer>
 </form>`;
 document.body.append(dialog);
 const q=selector=>dialog.querySelector(selector),form=q('form'),field=name=>form.elements.namedItem(name);
 populatePDFScales(field('scale'));
 const canvas=q('.pdf-canvas'),image=q('.pdf-canvas img'),notice=q('.pdf-notice'),zoom=q('[data-zoom]');
 const viewport=createPDFViewport(canvas,image,zoom);
 // Only keep recent pages of the current PDF. Changing any layout option
 // discards them before the next native rendering request is issued.
 const recent=new Map();
 let loadingTimer,renderedScale;
 const print=q('[data-print]'),save=q('[type=submit]'),hint=q('#pdf-range-hint');
 const details=q('[data-details]'),summary=q('[data-layout]'),settingsPanel=q('#export-settings');
 let supported=false,lastFormat=native?'pdf':'html',timer=null,page=1,total=0,ready=false;
 let selection=null,saveWhenReady=false,unsaved=false;
 const previewing=()=>supported&&field('format').value==='pdf';
 const excerpt=()=>field('selection').checked?selection:null;
 function showDetails(expand){
  details.setAttribute('aria-expanded',String(expand));
  details.querySelector('span').textContent=expand?'收起详情':'详细信息';
  dialog.classList.toggle('expanded',expand);
  settingsPanel.hidden=previewing()&&!expand;
 }
 function selectedLayout(){
  const settings=getSettings(),pdf=field('format').value==='pdf';
  return exportLayout({
   exportPaper:pdf?field('paper').value:settings.exportPaper,
   exportOrientation:pdf?field('orientation').value:settings.exportOrientation,
   exportMargin:pdf?field('margin').value:settings.exportMargin,
   exportScale:pdf?field('scale').value:settings.exportScale,
   exportLightPrint:field('light').checked,
   exportRunningMarks:field('running').checked
  });
 }
 function validate(){
  const active=previewing();
  let pages=[],error='';
  if(active)try{pages=selectedPages(field('pages').value,total);}catch(e){error=e.message;}
  field('pages').setAttribute('aria-invalid',String(!!error));
  hint.hidden=!active||(!error&&!pages.length);
  hint.textContent=error||(pages.length?'已选 '+pages.length+' 页，保留原页码':'');
  if(active){
   const layout=selectedLayout();
   const notes=[layout.paper==='letter'?'US Letter':'A4',layout.orientation==='portrait'?'纵向':'横向'];
   if(layout.scale==='fit'){
    notes.push(!ready?'尽量排成一页':total>1?'按原大小分页':(renderedScale||100)+'%');
   }else if(layout.scale!=='100')notes.push(layout.scale==='editor'?'编辑器宽度':layout.scale+'%');
   if(excerpt())notes.push('仅选中内容');
   if(error)notes.push('请检查页码');
   else if(pages.length)notes.push('已选 '+pages.length+' 页');
   if(unsaved)notes.push('含未保存修改');
   summary.textContent=notes.join(' · ');
  }
  save.disabled=!!error||saveWhenReady||(active&&!q('[data-retry]').hidden);print.disabled=!ready||!!error;
  return error?null:pages;
 }
 function pager(){
  const multiple=ready&&total>1;
  field('page').hidden=q('[data-prev]').hidden=q('[data-next]').hidden=!multiple;
  field('page').disabled=!multiple;
  zoom.disabled=!ready;
  field('page').value=ready?String(page):'–';
  q('[data-total]').textContent=multiple?'/ '+total:ready?'共 1 页':'';
  q('[data-prev]').disabled=!ready||page<=1;
  q('[data-next]').disabled=!ready||page>=total;
 }
 function showNotice(message,error=false){
  clearTimeout(loadingTimer);
  notice.hidden=!message;notice.querySelector('span').textContent=message;
  q('[data-retry]').hidden=!error;
  canvas.setAttribute('aria-busy',String(!!message&&!error));
  if(error){image.hidden=true;image.removeAttribute('src');}
 }
 function stop(){
  clearTimeout(loadingTimer);recent.clear();viewport.release();
  clearTimeout(timer);timer=null;ready=false;total=0;saveWhenReady=false;
  cancelPreview();
 }
 function close(){
  if(isComposing(getView()))return false;
  stop();selection=null;dialog.close();image.removeAttribute('src');image.hidden=true;restoreEditorFocus(getView());return true;
 }
 function refresh(delay=180){
  stop();
  const html=field('format').value==='html',layout=selectedLayout(),active=previewing();
  dialog.classList.toggle('with-preview',active);
  q('.pdf-preview').hidden=q('[data-range]').hidden=print.hidden=details.hidden=summary.hidden=!active;
  settingsPanel.hidden=active&&!dialog.classList.contains('expanded');
  q('[data-selection]').hidden=!selection;
  q('.export-page-options').hidden=html;
  q('#export-panel-title').textContent=active?'打印与导出':'导出文稿';
  save.textContent=active?'保存 PDF…':'导出…';
  const paper=`${layout.paper==='letter'?'US Letter':'A4'} ${layout.orientation==='landscape'?'横向':'纵向'} · 边距 ${layout.margin} mm`;
  const format=html?`HTML · 浏览器阅读 · 打印用 ${paper}`:`PDF · ${paper}`;
  q('.export-panel-summary').textContent=active?'':
   format+(layout.light?' · 浅色打印':'')+(layout.running?' · 标题与页码':'')+(unsaved?' · 含未保存修改':'');
  q('.export-running-preview').hidden=active||!layout.running;
  q('[data-preview-title]').textContent=getName().replace(/\.(?:md|markdown|txt)$/i,'');
  if(active){
   showNotice('正在排版…');
   timer=setTimeout(()=>{timer=null;if(dialog.open)onPreview(layout,page,excerpt());},delay);
  }else{image.hidden=true;image.removeAttribute('src');}
  validate();pager();
 }
 function receivePreview(result){
  if(!dialog.open||!previewing())return;
  if(result.error){ready=false;total=0;saveWhenReady=false;showNotice(result.error,true);}
  else{
   if(ready&&result.page!==page)return;
   viewport.release();
   ready=true;total=result.total;page=result.page;
   renderedScale=result.scalePercent;
   recent.delete(page);recent.set(page,result);
   if(recent.size>3)recent.delete(recent.keys().next().value);
   image.alt='第 '+page+' 页，共 '+total+' 页';image.src=result.image;image.hidden=false;
   canvas.scrollTop=0;canvas.scrollLeft=0;showNotice('');
  }
  pager();validate();
  if(ready&&saveWhenReady){saveWhenReady=false;submit(false);}
 }
 function jump(target){
  if(!ready)return;
  const next=Number.isInteger(target)?Math.max(1,Math.min(total,target)):page;
  if(next===page){pager();return;}
  page=next;
  if(recent.has(next)){receivePreview(recent.get(next));return;}
  pager();viewport.release();showNotice('');
  canvas.setAttribute('aria-busy','true');
  loadingTimer=setTimeout(()=>showNotice('正在加载…'),140);
  onPage(page);
 }
 function submit(printing){
  if(isBusy()||isComposing(getView())||printing&&!ready||previewing()&&!q('[data-retry]').hidden)return;
  const format=field('format').value;
  if(!native&&format==='pdf')return;
  const pages=validate();if(!pages)return;
  const layout=selectedLayout(),reuse=ready&&previewing(),text=excerpt();
  if(previewing()&&!ready){
   saveWhenReady=true;save.disabled=true;showNotice('排版完成后将打开保存窗口…');
   if(timer){clearTimeout(timer);timer=null;onPreview(layout,page,text);}
   return;
  }
  lastFormat=format;
  if(!reuse)stop();
  else{clearTimeout(loadingTimer);recent.clear();viewport.release();}
  selection=null;dialog.close();image.hidden=true;image.removeAttribute('src');
  restoreEditorFocus(getView());onExport(format,layout,{reuse,printing,pages,text});
 }
 field('format').querySelector('[value=pdf]').disabled=!native;
 form.onchange=event=>{if(!['page','pages'].includes(event.target.name))refresh();};
 field('pages').oninput=()=>{saveWhenReady=false;validate();};
 field('selection').onchange=()=>{page=1;field('pages').value='';image.hidden=true;image.removeAttribute('src');};
 field('page').onfocus=()=>field('page').select();
 const jumpToField=()=>jump(Number(field('page').value.normalize('NFKC'))||page);
 field('page').onchange=jumpToField;
 field('page').onkeydown=event=>{
  if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();jumpToField();canvas.focus();}
 };
 canvas.onkeydown=event=>{
  if(event.isComposing||event.metaKey||event.ctrlKey||event.altKey||event.target!==canvas)return;
  if(event.key===' '||event.key==='Enter'){event.preventDefault();if(!event.repeat)viewport.toggle();return;}
  const target={ArrowLeft:page-1,ArrowRight:page+1,PageUp:page-1,PageDown:page+1,Home:1,End:total}[event.key];
  if(target!==undefined){event.preventDefault();jump(target);}
 };
 q('[data-prev]').onclick=()=>jump(page-1);q('[data-next]').onclick=()=>jump(page+1);
 details.onclick=()=>{
  if(!settingsPanel.hidden&&field('pages').getAttribute('aria-invalid')==='true'){
   field('pages').focus();return;
  }
  viewport.preserveCenter(()=>showDetails(settingsPanel.hidden));
 };
 q('[data-retry]').onclick=()=>refresh(0);
 q('[data-close]').onclick=q('[data-cancel]').onclick=close;
 print.onclick=()=>submit(true);
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 form.addEventListener('submit',event=>{event.preventDefault();submit(false);});
 return {close,isOpen:()=>dialog.open,receivePreview,enablePreview(){supported=native;},open(){
  if(!getView()||isBusy()||isComposing(getView())||document.querySelector('dialog[open]'))return;
  const layout=exportLayout(getSettings());page=1;viewport.reset();
  const {state}=getView();unsaved=hasChanges();
  selection=state.selection.ranges.filter(r=>!r.empty).map(r=>state.sliceDoc(r.from,r.to)).join('\n\n');
  if(!selection.trim())selection=null;
  field('selection').checked=false;
  field('format').value=supported?'pdf':lastFormat;field('pages').value='';
  for(const name of ['paper','orientation','margin','scale'])field(name).value=String(layout[name]);
  field('light').checked=layout.light;field('running').checked=layout.running;
  q('[data-name]').textContent=getName();q('[data-name]').title=getName();
  showDetails(false);refresh(0);dialog.showModal();(previewing()?save:field('format')).focus({preventScroll:true});
 }};
}
