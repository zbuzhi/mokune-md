import {exportLayout} from './export-layout.mjs';
import {restoreEditorFocus} from './editor-focus.js';
export function createExportPanel({getView,isComposing,getSettings,getName,hasChanges,isBusy,native,onExport}){
 const dialog=document.createElement('dialog');dialog.id='export-panel';dialog.setAttribute('aria-labelledby','export-panel-title');
 dialog.innerHTML='<form><header><div><h2 id="export-panel-title">导出文稿</h2><p data-name></p></div><button type="button" data-close aria-label="关闭导出">×</button></header><label>格式<select name="format" aria-label="导出格式"><option value="pdf">PDF</option><option value="html">HTML</option></select></label><div class="export-page-options"><label>纸张<select name="paper" aria-label="导出纸张"><option value="a4">A4</option><option value="letter">US Letter</option></select></label><label>方向<select name="orientation" aria-label="导出方向"><option value="portrait">纵向</option><option value="landscape">横向</option></select></label><label>页边距<select name="margin" aria-label="导出页边距"><option value="10">10 mm</option><option value="14">14 mm</option><option value="20">20 mm</option><option value="25">25 mm</option></select></label></div><div class="export-print-options"><label><input type="checkbox" name="light">浅色打印</label><label><input type="checkbox" name="running">标题与页码</label></div><div class="export-running-preview" aria-label="页眉页脚预览" role="img" hidden><span data-preview-title></span><span>1 / …</span></div><p class="export-panel-summary" role="status"></p><footer><button type="button" data-cancel>取消</button><button type="submit">导出…</button></footer></form>';
 document.body.append(dialog);const form=dialog.querySelector('form'),field=name=>form.elements.namedItem(name);let lastFormat=native?'pdf':'html';
 function close(){if(isComposing(getView()))return false;dialog.close();restoreEditorFocus(getView());return true;}
 function selectedLayout(){
  const settings=getSettings(),pdf=field('format').value==='pdf';
  return exportLayout({
   exportPaper:pdf?field('paper').value:settings.exportPaper,
   exportOrientation:pdf?field('orientation').value:settings.exportOrientation,
   exportMargin:pdf?field('margin').value:settings.exportMargin,
   exportLightPrint:field('light').checked,
   exportRunningMarks:field('running').checked
  });
 }
 function summary(){
  const html=field('format').value==='html',layout=selectedLayout();
  dialog.querySelector('.export-page-options').hidden=html;
  const paper=`${layout.paper==='letter'?'US Letter':'A4'} ${layout.orientation==='landscape'?'横向':'纵向'} · 边距 ${layout.margin} mm`;
  const format=html?`HTML · 浏览器阅读 · 打印用 ${paper}`:`PDF · ${paper}`;
  dialog.querySelector('.export-panel-summary').textContent=format+(layout.light?' · 浅色打印':'')+(layout.running?' · 标题与页码':'')+(hasChanges()?' · 含未保存修改':'');
  dialog.querySelector('.export-running-preview').hidden=!layout.running;
  dialog.querySelector('[data-preview-title]').textContent=getName().replace(/\.(?:md|markdown|txt)$/i,'');
 }
 field('format').querySelector('[value=pdf]').disabled=!native;form.onchange=summary;
 dialog.querySelector('[data-close]').onclick=close;dialog.querySelector('[data-cancel]').onclick=close;
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 form.addEventListener('submit',event=>{event.preventDefault();if(isBusy()||isComposing(getView()))return;const format=field('format').value;if(!native&&format==='pdf')return;const layout=selectedLayout();lastFormat=format;if(close())onExport(format,layout);});
 return {close,isOpen:()=>dialog.open,open(){if(!getView()||isBusy()||isComposing(getView())||document.querySelector('dialog[open]'))return;const layout=exportLayout(getSettings());field('format').value=lastFormat;field('paper').value=layout.paper;field('orientation').value=layout.orientation;field('margin').value=String(layout.margin);field('light').checked=layout.light;field('running').checked=layout.running;dialog.querySelector('[data-name]').textContent=getName();summary();dialog.showModal();field('format').focus();}};
}
