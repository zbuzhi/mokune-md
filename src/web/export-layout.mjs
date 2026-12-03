export function exportLayout(settings={}){
 return {
  paper:settings.exportPaper==='letter'?'letter':'a4',
  orientation:settings.exportOrientation==='landscape'?'landscape':'portrait',
  margin:[10,14,20,25].includes(Number(settings.exportMargin))?Number(settings.exportMargin):14,
  light:settings.exportLightPrint===true,
  running:settings.exportRunningMarks===true
 };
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
