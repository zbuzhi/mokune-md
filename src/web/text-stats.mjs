const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'});
export function wordCount(text){
 const han=(text.match(/\p{Script=Han}/gu)||[]).length;
 return han+(text.replace(/\p{Script=Han}/gu,' ').match(/[\p{L}\p{N}_][\p{L}\p{N}_\p{M}]*/gu)||[]).length;
}

// CodeMirror shares unchanged Text nodes between revisions. Children meet
// at line breaks, so a word never spans the boundary between two children.
const counts=new WeakMap();
export function documentWordCount(doc){
 const cached=counts.get(doc);
 if(cached!==undefined)return cached;
 const count=doc.children
  ?doc.children.reduce((total,child)=>total+documentWordCount(child),0)
  :wordCount(doc.toString());
 counts.set(doc,count);
 return count;
}

export function selectionWordCount(state){
 return state.selection.ranges.reduce((count,range)=>{
  if(range.empty)return count;
  return count+(range.to-range.from>4096
   ?documentWordCount(state.doc.slice(range.from,range.to))
   :wordCount(state.sliceDoc(range.from,range.to)));
 },0);
}

export function selectionStats(state){
 const ranges=state.selection.ranges.filter(range=>!range.empty);
 if(!ranges.length)return null;
 let lines=0,last=0,characters=0;
 for(const {from,to} of ranges){
  const first=state.doc.lineAt(from).number,end=state.doc.lineAt(to-1).number;
  lines+=Math.max(0,end-Math.max(last,first-1));
  last=Math.max(last,end);
  characters+=characterCount(state.sliceDoc(from,to));
 }
 return {words:selectionWordCount(state),characters,lines,ranges:ranges.length};
}

function characterCount(text){
 let characters=0;for(const part of segmenter.segment(text))if(!/^\s+$/u.test(part.segment))characters++;
 return characters;
}

export function textStats(raw){
 const text=raw.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n'),words=wordCount(text);
 return {words,characters:characterCount(text),lines:text.split('\n').length,bytes:new TextEncoder().encode(raw).length,minutes:words?Math.max(1,Math.ceil(words/400)):0};
}
