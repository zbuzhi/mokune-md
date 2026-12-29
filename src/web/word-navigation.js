import {isolateHistory} from '@codemirror/commands';
import {EditorSelection,EditorState,findClusterBreak} from '@codemirror/state';
import {Direction,EditorView} from '@codemirror/view';
import {SearchCursor} from '@codemirror/search';
import {compositionState,isComposing} from './composition.js';

const chineseWords=new Intl.Segmenter('zh',{granularity:'word'});
const graphemes=new Intl.Segmenter('zh',{granularity:'grapheme'});
const han=/\p{Script=Han}/u;

// Cache one line so key repeat does not rebuild its segmentation on each step.
let lastText,segments;
function chineseSegments(text){
 if(text!==lastText){
  lastText=text;
  segments=han.test(text)?chineseWords.segment(text):null;
 }
 return segments;
}

export function wordAt(state,pos,side=1){
 const line=state.doc.lineAt(pos);
 if(!line.length)return null;
 const at=Math.max(line.from,Math.min(line.to-1,pos+(side<0?-1:0)));
 const words=chineseSegments(line.text),segment=words?.containing(at-line.from);
 if(segment?.isWordLike&&han.test(segment.segment))
  return EditorSelection.range(line.from+segment.index,line.from+segment.index+segment.segment.length);
 const offset=at-line.from;
 const from=Math.max(0,offset-160),to=Math.min(line.length,offset+161);
 const text=line.text.slice(from,to);
 for(const match of text.matchAll(/[A-Za-z0-9]+(?:[_-]+[A-Za-z0-9]+)+/g)){
  const start=from+match.index,end=start+match[0].length;
  if(offset<start||offset>=end)continue;
  // Do not join across source punctuation or return a cropped token.
  if(start===from&&from&&/[A-Za-z0-9_-]/.test(line.text[from-1])||
     end===to&&to<line.length&&/[A-Za-z0-9_-]/.test(line.text[to]))break;
  return EditorSelection.range(line.from+start,line.from+end);
 }
 if(segment?.isWordLike)return EditorSelection.range(line.from+segment.index,line.from+segment.index+segment.segment.length);
 const fallback=state.wordAt(at);
 // At a caret immediately before punctuation CodeMirror prefers the word on
 // the left. Narrow that result to the same Chinese word as a double click.
 if(fallback&&words&&fallback.to===at){
  const left=words.containing(at-line.from-1);
  if(left?.isWordLike)return EditorSelection.range(line.from+left.index,at);
 }
 return fallback;
}

function segmentedBoundary(line,offset,forward){
 const words=chineseSegments(line.text);
 let part=words?.containing(forward?offset:offset-1);
 if(!part)return null;
 if(/^\s+$/u.test(part.segment)){
  const adjacent=words.containing(forward?part.index+part.segment.length:part.index-1);
  if(adjacent)part=adjacent;
 }
 return forward?part.index+part.segment.length:part.index;
}

// Keep CodeMirror's visual traversal, including its handling of atomic widgets.
// Only narrow the distance on Chinese lines whose visual order is left-to-right.
function step(view,range,right){
 const line=view.state.doc.lineAt(range.head);
 const forward=view.textDirectionAt(range.head)===Direction.LTR?right:!right;
 const offset=range.head-line.from,boundary=segmentedBoundary(line,offset,right);
 if(boundary!==null&&view.bidiSpans(line).every(span=>span.level===0)){
   let remaining=Math.abs(boundary-offset);
   return view.moveByChar(range,forward,first=>{
    remaining-=first.length;
    return next=>{
     if(remaining<=0)return false;
     remaining-=next.length;
     return true;
    };
   });
 }
 return view.moveByGroup(range,forward);
}

export function moveByWord(view,right,extend){
 if(isComposing(view))return false;
 const {selection}=view.state;
 if(!selection.ranges.some(range=>chineseSegments(view.state.doc.lineAt(range.head).text)))return false;
 const ranges=selection.ranges.map(range=>{
  const forward=view.textDirectionAt(range.head)===Direction.LTR?right:!right;
  if(!extend&&!range.empty)return EditorSelection.cursor(forward?range.to:range.from);
  if(extend&&range.undirectional&&(range.head>=range.anchor)!==forward)
   range=EditorSelection.range(range.head,range.anchor);
  const head=step(view,range,right);
  return extend?EditorSelection.range(range.anchor,head.head,head.goalColumn,head.bidiLevel,head.assoc):head;
 });
 view.dispatch({selection:EditorSelection.create(ranges,selection.mainIndex),userEvent:'select.keyboard',scrollIntoView:true});
 return true;
}

// Deletion follows document order, including on bidirectional lines. At a
// line boundary a single press joins the lines and leaves adjacent words intact.
function deleteTo(state,pos,forward){
 const line=state.doc.lineAt(pos),offset=pos-line.from,edge=forward?line.length:0;
 if(offset===edge)return Math.max(0,Math.min(state.doc.length,pos+(forward?1:-1)));
 const boundary=segmentedBoundary(line,offset,forward);
 if(boundary!==null)return line.from+boundary;

 // Preserve CodeMirror's language-specific character groups on non-Han lines:
 // skip a single leading space, then delete one run of the same category.
 const categorize=state.charCategorizer(pos);
 let at=offset,category;
 while(at!==edge){
  const next=findClusterBreak(line.text,at,forward);
  const cluster=line.text.slice(Math.min(at,next),Math.max(at,next));
  const kind=categorize(cluster);
  if(category!==undefined&&category!==kind)break;
  if(at!==offset||cluster!==' ')category=kind;
  at=next;
 }
 return line.from+at;
}

let lastGlyphText,glyphs;
function glyphEdge(doc,pos,forward){
 // Go-to-column and restored sessions can place a UTF-16 offset inside a glyph.
 const line=doc.lineAt(pos),offset=pos-line.from;
 if(offset===0||offset===line.length)return pos;
 const text=line.text;
 if(text.charCodeAt(offset)<128&&text.charCodeAt(offset-1)<128)return pos;
 if(text!==lastGlyphText){
  lastGlyphText=text;
  glyphs=graphemes.segment(text);
 }
 const {index,segment}=glyphs.containing(offset);
 return index===offset?pos:line.from+index+(forward?segment.length:0);
}

// Keep CodeMirror's indentation, paired brackets, atomic ranges and history.
// Extend only partial glyph deletions, in the original document coordinates.
export const protectGlyphs=EditorState.transactionFilter.of(tr=>{
 if(!tr.docChanged||!(tr.isUserEvent('delete.backward')||tr.isUserEvent('delete.forward')||
    tr.isUserEvent('delete.selection'))||tr.startState.field(compositionState,false))return tr;
 const {doc}=tr.startState,extra=[];
 tr.changes.iterChanges((from,to,_start,_end,insert)=>{
  if(insert.length||from===to)return;
  const left=glyphEdge(doc,from,false),right=glyphEdge(doc,to,true);
  if(left<from)extra.push({from:left,to:from});
  if(right>to)extra.push({from:to,to:right});
 });
 return extra.length?[tr,{changes:extra}]:tr;
});

function deletionEdge(doc,sets,pos,forward){
 pos=glyphEdge(doc,pos,forward);
 let previous;
 do{
  previous=pos;
  for(const set of sets)set.between(pos,pos,(from,to)=>{
   if(from<pos&&pos<to)pos=forward?to:from;
  });
 }while(previous!==pos);
 return pos;
}

export function deleteByWord(view,forward){
 if(view.state.readOnly||isComposing(view))return false;
 const {state}=view,atoms=state.facet(EditorView.atomicRanges).map(get=>get(view));
 const change=state.changeByRange(range=>{
  const end=range.empty?deleteTo(state,range.head,forward):range.head;
  if(end===range.anchor)return {range};
  const from=deletionEdge(state.doc,atoms,Math.min(range.anchor,end),false);
  const to=deletionEdge(state.doc,atoms,Math.max(range.anchor,end),true);
  return {changes:{from,to},range:EditorSelection.cursor(from)};
 });
 if(!change.changes.empty)view.dispatch({...change,annotations:isolateHistory.of('full'),
  userEvent:forward?'delete.forward':'delete.backward',scrollIntoView:true});
 return true;
}

// Search only gaps between existing selections. This preserves the main
// selection even when the literal matches overlap (e.g. the middle of "aaaa").
function* occurrences(state,selection,text,whole){
 const {ranges,main}=selection;
 let start=ranges.at(-1).to;
 for(const next of [null,...ranges]){
  const end=next?next.from:state.doc.length;
  if(end-start>=text.length){
   const cursor=new SearchCursor(state.doc,text,start,end);
   while(!cursor.next().done){
    const {from,to}=cursor.value;
    // SearchCursor normalizes Unicode. Replacing visible selections must
    // never silently change a different spelling or split a composed glyph.
    if(state.sliceDoc(from,to)!==text||glyphEdge(state.doc,from,false)!==from||glyphEdge(state.doc,to,true)!==to)continue;
    if(whole){
     const word=wordAt(state,from);
     if(!word||word.from!==from||word.to!==to)continue;
    }
    yield main.anchor>main.head?EditorSelection.range(to,from):EditorSelection.range(from,to);
   }
  }
  start=next?next.to:0;
 }
}

export function selectOccurrences(view,all,feedback){
 if(isComposing(view))return true;
 const {state}=view,{ranges,mainIndex}=state.selection;
 const expand=ranges.some(r=>r.empty);
 const selection=expand?EditorSelection.create(ranges.map(r=>r.empty?(wordAt(state,r.head)||r):r),mainIndex):state.selection;
 if(expand&&!all){
  if(!selection.eq(state.selection))view.dispatch({selection,userEvent:'select.keyboard',scrollIntoView:true});
  return true;
 }
 const {main}=selection,text=state.sliceDoc(main.from,main.to);
 if(!text||selection.ranges.some(r=>state.sliceDoc(r.from,r.to)!==text)){
  if(selection.ranges.length>1)feedback('请先选中相同的文字');
  return true;
 }
 // Chinese words commonly touch. Keep whole-word navigation for Latin
 // identifiers, but let an explicit Select All use the exact selected text.
 const word=(!all||expand)&&!han.test(text)&&wordAt(state,main.from);
 const whole=word&&word.from===main.from&&word.to===main.to;
 const found=selection.ranges.slice();
 for(const match of occurrences(state,selection,text,whole)){
  if(!all){
   view.dispatch({selection:selection.addRange(match,false),effects:EditorView.scrollIntoView(match.head),userEvent:'select.keyboard'});
   return true;
  }
  if(found.length>=1000){feedback('匹配超过 1000 处，请用文内查找缩小范围');return true;}
  found.push(match);
 }
 if(all){
  const result=EditorSelection.create(found,selection.mainIndex);
  if(!result.eq(state.selection))view.dispatch({selection:result,userEvent:'select.search.matches',scrollIntoView:true});
 }else feedback('已选中全部匹配');
 return true;
}
