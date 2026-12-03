import {restoreEditorFocus} from './editor-focus.js';
import {decodeSource} from './source.mjs';

const endingNames=new Map([['\r\n','CRLF'],['\n','LF'],['\r','CR']]);
const previewLimit=200000;
const lineLimit=2000;

function formatSummary({bom,eols,text}){
 const counts=new Map();
 for(const ending of eols)counts.set(ending,(counts.get(ending)||0)+1);
 const names=[...endingNames].filter(([ending])=>counts.has(ending))
  .map(([ending,name])=>counts.size>1?`${name} × ${counts.get(ending)}`:name);
 return [bom?'UTF-8 BOM':'UTF-8',names.join(' / ')||'无换行',text.endsWith('\n')?'末尾有换行':'末尾无换行'].join(' · ');
}

function paint(pre,source,other,showEndings){
 const lines=source.text.slice(0,previewLimit).split('\n').slice(0,lineLimit);
 const comparison=other.text.slice(0,previewLimit).split('\n').slice(0,lineLimit);
 let start=0,end=0;
 while(start<lines.length&&start<comparison.length&&lines[start]===comparison[start])start++;
 while(end<lines.length-start&&end<comparison.length-start&&lines[lines.length-end-1]===comparison[comparison.length-end-1])end++;
 pre.replaceChildren();
 for(const [index,text] of lines.entries()){
  const line=document.createElement('div');
  if(index>=start&&index<lines.length-end)line.classList.add('comparison-change');
  line.textContent=text||' ';
  if(showEndings&&source.eols[index]!==other.eols[index]){
   const marker=document.createElement('span');
   marker.className='comparison-ending';
   marker.textContent=endingNames.get(source.eols[index])??'无行尾';
   line.append(marker);
  }
  pre.append(line);
 }
}

export function createComparison({getView,isComposing,onOpenChange}){
 const dialog=document.createElement('dialog');
 dialog.id='comparison';
 dialog.setAttribute('aria-labelledby','comparison-title');
 dialog.tabIndex=-1;
 dialog.innerHTML='<header><div><h2 id="comparison-title"></h2><p id="comparison-note"></p></div><button data-close aria-label="关闭比较">×</button></header><div class="comparison-columns"><section><h3 id="comparison-left-label"></h3><p class="comparison-format"></p><pre id="comparison-left" tabindex="0"></pre></section><section><h3 id="comparison-right-label"></h3><p class="comparison-format"></p><pre id="comparison-right" tabindex="0"></pre></section></div><footer><span role="status" class="comparison-status"></span><div class="comparison-actions"><button id="comparison-restore" type="button">恢复到编辑器</button><button id="comparison-copy-restore" type="button" hidden>保留副本并恢复…</button></div></footer>';
 document.body.append(dialog);
 const closeButton=dialog.querySelector('[data-close]');
 const restoreButton=dialog.querySelector('#comparison-restore');
 const copyButton=dialog.querySelector('#comparison-copy-restore');
 const status=dialog.querySelector('.comparison-status');
 const description='高亮显示差异。恢复使用完整原文。';
 let callback,copy,generation=0,busy=false;

 function close(){
  if(busy)return;
  generation++;
  if(!dialog.open)return;
  dialog.close();
  onOpenChange(false);
  restoreEditorFocus(getView());
 }
 function confirm(){
  if(busy||!callback||isComposing(getView()))return;
  const action=callback;
  close();
  action();
 }
 closeButton.onclick=close;
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 restoreButton.onclick=confirm;
 restoreButton.title='恢复到编辑器 · ⌥Enter';
 copyButton.onclick=async()=>{
  if(busy||!copy||isComposing(getView()))return;
  busy=true;
  restoreButton.disabled=copyButton.disabled=closeButton.disabled=true;
  status.textContent='正在保存当前稿副本…';
  let saved=false;
  try{
   saved=await copy();
   status.textContent=saved?description:'已取消保存副本。';
  }catch(error){status.textContent=error.message;}
  finally{
   busy=false;
   restoreButton.disabled=copyButton.disabled=closeButton.disabled=false;
  }
  if(saved)confirm();
  else copyButton.focus();
 };
 dialog.addEventListener('keydown',event=>{
  if(event.altKey&&event.key==='Enter'&&callback){
   event.preventDefault();
   confirm();
  }
 });

 return {
  close,
  open({title,leftLabel='当前编辑',rightLabel='历史版本',left,right,note='',restore,saveCopy}){
   if(!getView()||isComposing(getView())||dialog.open)return;
   const ticket=++generation,current=decodeSource(left),previous=decodeSource(right);
   const sameBody=current.text.replace(/\n$/,'')===previous.text.replace(/\n$/,'');
   const changes=[];
   if(current.bom!==previous.bom)changes.push('BOM 不同');
   if(sameBody){
    let count=0,first=0;
    for(let i=0;i<Math.max(current.eols.length,previous.eols.length);i++){
     if(current.eols[i]===previous.eols[i])continue;
     if(!count)first=i+1;
     count++;
    }
    if(count)changes.push(`${count} 处行尾不同，从第 ${first} 行起`);
   }
   const details=left===right?['两侧原文一致']:sameBody?['正文一致',...changes]:changes;
   callback=restore;
   copy=restore&&saveCopy;
   dialog.querySelector('h2').textContent=title;
   dialog.querySelector('#comparison-note').textContent=[note,...details,'预览最多显示前 2,000 行 / 200,000 字符'].filter(Boolean).join(' · ');
   dialog.querySelector('#comparison-left-label').textContent=leftLabel;
   dialog.querySelector('#comparison-right-label').textContent=rightLabel;
   const formats=dialog.querySelectorAll('.comparison-format');
   formats[0].textContent=formatSummary(current);
   formats[1].textContent=formatSummary(previous);
   paint(dialog.querySelector('#comparison-left'),current,previous,sameBody);
   paint(dialog.querySelector('#comparison-right'),previous,current,sameBody);
   status.textContent=restore?description:'高亮显示差异。';
   restoreButton.hidden=!restore;
   copyButton.hidden=!copy;
   setTimeout(()=>{
    if(ticket!==generation)return;
    dialog.showModal();
    onOpenChange(true);
    closeButton.focus();
   },0);
  }
 };
}
