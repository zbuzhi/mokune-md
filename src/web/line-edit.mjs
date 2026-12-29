import {EditorSelection} from '@codemirror/state';
import {isolateHistory} from '@codemirror/commands';
import {restoreEols} from './source.mjs';

export function currentLinesText(state,metadata){
 const lines=new Set(state.selection.ranges.map(range=>state.doc.lineAt(range.head).number));
 return [...lines].sort((a,b)=>a-b).map(number=>{
  const line=state.doc.line(number);
  return line.text+(number<state.doc.lines?(metadata.eols[number-1]??metadata.preferred):'');
 }).join('');
}

function selectedBlocks(state,mergeAdjacent=true){
 const {doc,selection}=state,blocks=[];
 for(const [index,range] of selection.ranges.entries()){
  const first=doc.lineAt(range.from).number;
  const last=doc.lineAt(range.empty?range.to:range.to-1).number;
  const previous=blocks.at(-1);
  if(previous&&first<=previous.last+(mergeAdjacent?1:0)){
   previous.last=Math.max(last,previous.last);
   previous.indices.push(index);
  }else blocks.push({first,last,indices:[index]});
 }
 return blocks;
}

export const lineCommands=['selectWholeLines','deleteWholeLines','insertLineAbove','insertLineBelow','joinLines'];

function joinLines(state){
 const {doc}=state,breaks=[];
 for(const {first,last} of selectedBlocks(state,false)){
  const end=first===last?Math.min(first+1,doc.lines):last;
  for(let n=first;n<end;n++){
   const left=doc.line(n),right=doc.line(n+1);
   const from=left.to-left.text.match(/[ \t]*$/)[0].length;
   const to=right.from+right.text.match(/^[ \t]*/)[0].length;
   const previous=breaks.at(-1);
   if(previous&&from<=previous.to)previous.to=to;
   else breaks.push({from,to});
  }
 }
 if(!breaks.length)return null;
 const edits=breaks.map(({from,to})=>{
  const left=doc.sliceString(Math.max(0,from-2),from),right=doc.sliceString(to,Math.min(doc.length,to+2));
  const compact=!left||!right||/[\n\p{Script=Han}\p{Ps}，。！？；：、]$/u.test(left)||
     /^[\n\p{Script=Han}\p{Pe}，。！？；：、,.!?;:]/u.test(right);
  return {from,to,insert:compact?'':' '};
 });
 return {changes:edits,annotations:isolateHistory.of('full'),userEvent:'input.joinLines',scrollIntoView:true};
}

export function editWholeLines(state,command){
 if(!lineCommands.includes(command))return null;
 const {doc,selection}=state,select=command==='selectWholeLines',remove=command==='deleteWholeLines';
 if(!select&&state.readOnly)return null;
 if(command==='joinLines')return joinLines(state);
 const blocks=selectedBlocks(state,select||remove);
 const main=blocks.findIndex(block=>block.indices.includes(selection.mainIndex));
 const ranges=[],edits=[];
 let shift=0;
 for(const {first,last,indices} of blocks){
  const start=doc.line(first),end=doc.line(last);
  const after=last<doc.lines?end.to+1:end.to;
  if(select){
   const range=selection.ranges[indices.includes(selection.mainIndex)?selection.mainIndex:indices[0]];
   ranges.push(range.anchor<=range.head?EditorSelection.range(start.from,after):EditorSelection.range(after,start.from));
   continue;
  }
  if(remove){
   const from=last===doc.lines?Math.max(0,start.from-1):start.from;
   if(after>from)edits.push({from,to:after});
   ranges.push(EditorSelection.cursor(from+shift));
   shift-=after-from;
  }else{
   const above=command==='insertLineAbove',line=above?start:end;
   const indent=line.text.match(/^[ \t]*/)[0],from=above?line.from:line.to;
   const insert=above?indent+'\n':'\n'+indent;
   edits.push({from,insert});
   ranges.push(EditorSelection.cursor(from+shift+insert.length-(above?1:0)));
   shift+=insert.length;
  }
 }
 const result={selection:EditorSelection.create(ranges,main),scrollIntoView:true};
 if(select)return {...result,userEvent:'select.line'};
 if(!edits.length)return null;
 return {...result,changes:edits,annotations:isolateHistory.of('full'),userEvent:remove?'delete.line':'input.line'};
}

export function moveLines(state,metadata,direction){
 if(state.readOnly)return null;
 const {doc,selection}=state;
 const changes=[],ranges=selection.ranges.slice(),eols=metadata.eols.slice();
 for(const {first,last,indices} of selectedBlocks(state)){
  const neighbor=direction<0?first-1:last+1;
  if(neighbor<1||neighbor>doc.lines)continue;
  const adjacent=doc.line(neighbor);
  const start=Math.min(neighbor,first),end=Math.max(neighbor,last);
  const order=Array.from({length:last-first+1},(_,index)=>first+index);
  if(direction<0)order.push(neighbor);
  else order.unshift(neighbor);
  const lines=order.map(number=>doc.line(number));
  changes.push({from:doc.line(start).from,to:doc.line(end).to,insert:lines.map(line=>line.text).join('\n')});

  // Keep line endings with their lines. At EOF transfer the last line's
  // separator to the old EOF line if it moved into the interior.
  const endings=order.map(number=>number===doc.lines?undefined:metadata.eols[number-1]??metadata.preferred);
  if(end===doc.lines){
   const eof=endings.indexOf(undefined);
   if(eof!==endings.length-1)endings[eof]=endings.at(-1);
   endings.pop();
  }
  endings.forEach((ending,index)=>{eols[start-1+index]=ending;});

  const shift=direction*(adjacent.length+1);
  for(const index of indices){
   const range=selection.ranges[index];
   ranges[index]=EditorSelection.range(Math.min(doc.length,range.anchor+shift),Math.min(doc.length,range.head+shift));
  }
 }
 if(!changes.length)return null;
 return {changes,selection:EditorSelection.create(ranges,selection.mainIndex),effects:restoreEols.of({...metadata,eols}),
  annotations:isolateHistory.of('full'),userEvent:'move.line',scrollIntoView:true};
}

export function duplicateLines(state,metadata,direction){
 if(state.readOnly)return null;
 const above=direction<0;
 const {doc,selection}=state,changes=[],ranges=selection.ranges.slice(),eols=[];
 let shift=0,endingIndex=0;
 for(const {first,last,indices} of selectedBlocks(state)){
  const start=doc.line(first).from,end=doc.line(last).to;
  const block=doc.sliceString(start,end);
  const insert=above?block+'\n':'\n'+block;
  changes.push({from:above?start:end,insert});

  // Keep the copied lines' internal separators. The only new separator
  // without a source is the one needed when the last line has no ending.
  for(let i=endingIndex;i<last-1;i++)eols.push(metadata.eols[i]);
  eols.push(metadata.eols[last-1]??metadata.preferred);
  for(let i=first-1;i<last-1;i++)eols.push(metadata.eols[i]);
  endingIndex=last-1;

  const offset=above?shift:shift+insert.length;
  for(const index of indices){
   const range=selection.ranges[index];
   ranges[index]=EditorSelection.range(range.anchor+offset,range.head+offset);
  }
  shift+=insert.length;
 }
 for(let i=endingIndex;i<metadata.eols.length;i++)eols.push(metadata.eols[i]);
 return {changes,selection:EditorSelection.create(ranges,selection.mainIndex),effects:restoreEols.of({...metadata,eols}),
  annotations:isolateHistory.of('full'),userEvent:'input.duplicateLine',scrollIntoView:true};
}

export function logicalLineBoundary(state,end,extend){
 const {doc,selection}=state;
 return EditorSelection.create(selection.ranges.map(range=>{
  const line=doc.lineAt(range.head),target=end?line.to:line.from;
  return extend?EditorSelection.range(range.anchor,target):EditorSelection.cursor(target);
 }),selection.mainIndex);
}
