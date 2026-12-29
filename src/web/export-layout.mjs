const scales=['80','90','100','110','120','fit','editor'];
const scaleNames={100:'100% · 适合纸宽',fit:'尽量排成一页',editor:'沿用编辑器宽度'};
export function populatePDFScales(select){
 for(const scale of scales){
  const option=new Option(scaleNames[scale]??scale+'%',scale);
  if(scale==='fit')option.title='在 80% 到 100% 之间试排。内容过长或有手动分页时，按 100% 分页。';
  select.add(option);
 }
}

export function exportLayout(settings={}){
 return {
  paper:settings.exportPaper==='letter'?'letter':'a4',
  orientation:settings.exportOrientation==='landscape'?'landscape':'portrait',
  margin:[10,14,20,25].includes(Number(settings.exportMargin))?Number(settings.exportMargin):14,
  scale:scales.includes(String(settings.exportScale))?String(settings.exportScale):'100',
  light:settings.exportLightPrint===true,
  running:settings.exportRunningMarks===true
 };
}

// One-based pages in document order. A blank field means the entire PDF.
export function selectedPages(value,total){
 const text=value.trim().replace(/[０-９]/g,digit=>String(digit.charCodeAt(0)-0xff10)).replace(/[，、]/g,',').replace(/[–—－]/g,'-');
 if(!text)return [];
 if(!Number.isInteger(total)||total<1||total>300)throw new Error('请等待预览完成');
 const pages=new Set();
 for(const part of text.split(',')){
  const match=part.trim().match(/^(\d{1,3})(?:\s*-\s*(\d{1,3}))?$/);
  if(!match)throw new Error('页码请写成 1-3, 5');
  const from=Number(match[1]),to=Number(match[2]??match[1]);
  if(from<1||to>total||from>to)throw new Error('请填写 1 至 '+total+' 以内的页码，范围从小到大');
  for(let i=from;i<=to;i++)pages.add(i);
 }
 return [...pages].sort((a,b)=>a-b);
}
const printColors={
 background:'#ffffff',foreground:'#212529',muted:'#555f67',accent:'#264d66',surface:'#f2f4f5',border:'#cbd2d6',
 selection:'#e4ebef',keyword:'#733583',string:'#286441',function:'#2e526c',number:'#934b29',comment:'#59656c',
 heading:'#212529',heading2:'#212529',codeBackground:'#f2f4f5',quoteBackground:'#f2f4f5',inlineCode:'#264d66'
};
export function lightPrintTheme(theme){return {...theme,...printColors,dark:false};}

function cssString(value){
 return '"'+String(value).replace(/[\u0000-\u001f"\\<>]/g,char=>'\\'+char.charCodeAt(0).toString(16)+' ')+'"';
}
export function exportPageCSS(layout,title=''){
 const height=(layout.paper==='letter'?(layout.orientation==='landscape'?215.9:279.4):(layout.orientation==='landscape'?210:297))-2*layout.margin;
 const marks=layout.running?`
 @top-left{content:${cssString(title.slice(0,100))};font:9pt -apple-system,sans-serif;color:#525b61;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 @bottom-center{content:counter(page) " / " counter(pages);font:9pt -apple-system,sans-serif;color:#525b61}
 `:'';
 const light=layout.light?`html[data-print-light]{
  ${Object.entries(printColors).map(([name,value])=>'--'+name+':'+value).join(';')};color-scheme:light
 }.document.theme-dark{
  --callout-note:#225e90;--callout-tip:#2c6848;--callout-important:#67458a;--callout-warning:#876015;--callout-caution:#913e41
 }`:'';
 return `@page{size:${layout.paper==='letter'?'Letter':'A4'} ${layout.orientation};margin:${layout.margin}mm${marks?';'+marks:''}}@media print{.document{width:min(100%,var(--line-width));margin:0 auto}img,.export-diagram svg{max-height:calc(${height}mm - 60px)}${light}}`;
}
export const isPageBreak=source=>/^\s*<!--\s*page[ -]?break\s*-->\s*$/i.test(source);
