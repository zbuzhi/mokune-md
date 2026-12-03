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

function selectedBlocks(state){
 const {doc,selection}=state,blocks=[];
 for(const [index,range] of selection.ranges.entries()){
  const first=doc.lineAt(range.from).number;
  const last=doc.lineAt(range.empty?range.to:range.to-1).number;
  const previous=blocks.at(-1);
  if(previous&&first<=previous.last+1){
   previous.last=Math.max(last,previous.last);
   previous.indices.push(index);
  }else blocks.push({first,last,indices:[index]});
 }
 return blocks;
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

export function duplicateLinesDown(state,metadata){
 if(state.readOnly)return null;
 const {doc,selection}=state,changes=[],ranges=selection.ranges.slice(),eols=[];
 let shift=0,endingIndex=0;
 for(const {first,last,indices} of selectedBlocks(state)){
  const start=doc.line(first).from,end=doc.line(last).to;
  const insert='\n'+doc.sliceString(start,end);
  changes.push({from:end,insert});

  // Keep the copied lines' internal separators. The only new separator
  // without a source is the one needed when the last line has no ending.
  for(let i=endingIndex;i<last-1;i++)eols.push(metadata.eols[i]);
  eols.push(metadata.eols[last-1]??metadata.preferred);
  for(let i=first-1;i<last-1;i++)eols.push(metadata.eols[i]);
  endingIndex=last-1;

  shift+=insert.length;
  for(const index of indices){
   const range=selection.ranges[index];
   ranges[index]=EditorSelection.range(range.anchor+shift,range.head+shift);
  }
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
