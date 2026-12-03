import {markdownLanguage} from '@codemirror/lang-markdown';
import {mathSpans} from './math-model.mjs';
import {rangeIndex} from './range-index.mjs';

// Positions are offsets into the original JS string (UTF-16), never into a
// normalized or rendered copy. Callers can reuse CodeMirror's syntax tree.
export function spellingCandidates(text,{ranges,tree,excluded=[],maxWords=300,maxCharacters=40000}={}){
 if(typeof text!=='string')return {items:[],truncated:false};
 const limit=Math.max(1,Math.min(300,Number(maxWords)||300)),budget=Math.max(1,Math.min(40000,Number(maxCharacters)||40000));
 const requested=(ranges||[{from:0,to:text.length}]).filter(range=>Number.isInteger(range?.from)&&Number.isInteger(range?.to)&&range.to>range.from).map(range=>({from:Math.max(0,range.from),to:Math.min(text.length,range.to)})).filter(range=>range.to>range.from).sort((a,b)=>a.from-b.from);
 const merged=[];for(const range of requested){const last=merged.at(-1);if(last&&range.from<=last.to)last.to=Math.max(last.to,range.to);else merged.push({...range});}
 let remaining=budget,truncated=false;const windows=[];
 for(const range of merged){if(!remaining){truncated=true;break;}const end=Math.min(range.to,range.from+remaining);windows.push({from:range.from,to:end});remaining-=end-range.from;if(end<range.to)truncated=true;}
 if(!windows.length)return {items:[],truncated};
 if(!tree){if(text.length>200000)return {items:[],truncated:true};tree=markdownLanguage.parser.parse(text);}
 const blocked=[...excluded.filter(range=>Number.isInteger(range?.from)&&Number.isInteger(range?.to))];
 const front=/^(?:\ufeff)?---[ \t]*(?:\r\n|\n|\r)[\s\S]*?^(?:---|\.\.\.)[ \t]*(?=\r?$)/m.exec(text.slice(0,65536));if(front?.index===0)blocked.push({from:0,to:front[0].length});
 const syntaxExcluded=new Set(['FencedCode','CodeBlock','InlineCode','HTMLBlock','HTMLTag','URL','LinkTitle','LinkLabel','LinkReference','Entity','Escape']);
 for(const window of windows){
  tree.iterate({from:window.from,to:window.to,enter(node){
   if(syntaxExcluded.has(node.name)){blocked.push({from:node.from,to:node.to});return false;}
   // A single-paragraph display formula may be much larger than a viewport.
   if(node.name==='Paragraph'){
    const start=text.slice(node.from,node.from+16),end=text.slice(Math.max(node.from,node.to-16),node.to);
    if((/^ {0,3}\$\$(?:\s|$)/.test(start)&&/\$\$\s*$/.test(end))||(/^ {0,3}\\\[(?:\s|$)/.test(start)&&/\\\]\s*$/.test(end))){blocked.push({from:node.from,to:node.to});return false;}
   }
  }});
  const from=Math.max(0,window.from-8000),to=Math.min(text.length,window.to+8000),local=text.slice(from,to),localExcluded=blocked.filter(range=>range.from<to&&range.to>from).map(range=>({from:Math.max(0,range.from-from),to:Math.min(local.length,range.to-from)}));
  for(const span of mathSpans(local,localExcluded))blocked.push({from:span.from+from,to:span.to+from});
  for(const match of local.matchAll(/\b(?:[a-z][a-z0-9+.-]{0,31}:\/\/|www\.)[^\s<>()]+|\b[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}\b/gi))blocked.push({from:from+match.index,to:from+match.index+match[0].length});
 }
 const overlaps=rangeIndex(blocked),items=[];
 for(const window of windows){
  const slice=text.slice(window.from,window.to);
  for(const match of slice.matchAll(/[\p{Script=Latin}][\p{Script=Latin}\p{M}]*(?:['’][\p{Script=Latin}][\p{Script=Latin}\p{M}]*)*/gu)){
   const word=match[0],from=window.from+match.index,to=from+word.length,before=text[from-1]||'',after=text[to]||'';
   if(word.length<2||word.length>64||overlaps(from,to)||/^[A-Z]{2,}$/.test(word)||/[a-z][A-Z]/.test(word))continue;
   // Do not split identifiers, paths, email addresses or domain/file names into
   // apparent prose words. Han characters remain valid neighboring boundaries.
   if(/[\p{Script=Latin}\p{M}\p{N}_/\\@]/u.test(before)||/[\p{Script=Latin}\p{M}\p{N}_/\\@]/u.test(after))continue;
   if(before==='.'&&/[\p{L}\p{N}]/u.test(text[from-2]||'')||after==='.'&&/[\p{L}\p{N}]/u.test(text[to+1]||''))continue;
   if(from<window.from||to>window.to)continue;
   if(items.length>=limit){truncated=true;return {items,truncated};}items.push({word,from,to});
  }
 }
 return {items,truncated};
}
