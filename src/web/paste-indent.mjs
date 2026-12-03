import {EditorState, countColumn, findColumn} from '@codemirror/state';
import {isolateHistory} from '@codemirror/commands';

const indentOf=text=>/^[ \t]*/.exec(text)[0];

function alignIndent(text,prefix,tabSize){
 const lines=text.split('\n');
 const indents=lines.map(indentOf);
 let common=Infinity;
 for(const [index,line] of lines.entries()){
  if(line.length>indents[index].length)common=Math.min(common,countColumn(indents[index],tabSize));
 }
 if(!Number.isFinite(common))return text;

 const destination=countColumn(prefix,tabSize);
 return lines.map((line,index)=>{
  const indent=indents[index];
  if(line.length===indent.length)return line;
  const width=countColumn(indent,tabSize)-common;
  const suffix=indent.slice(findColumn(indent,common,tabSize));
  // Keep clipboard tabs whenever they line up at the destination. A tab
  // crossing the common indent or a shifted tab stop needs exact spaces.
  const aligned=countColumn(prefix+suffix,tabSize)-destination===width?suffix:' '.repeat(width);
  return (index===0?'':prefix)+aligned+line.slice(indent.length);
 }).join('\n');
}

export const preservePasteIndent=EditorState.transactionFilter.of(transaction=>{
 if(!transaction.isUserEvent('input.paste')||transaction.startState.readOnly)return transaction;
 const {doc,tabSize}=transaction.startState;
 const corrections=[];
 let multiline=false;
 transaction.changes.iterChanges((from,_to,insertedFrom,insertedTo,inserted)=>{
  if(inserted.lines<2)return;
  multiline=true;
  const line=doc.lineAt(from);
  const prefix=doc.sliceString(line.from,from);
  if(!prefix||prefix!==indentOf(prefix))return;
  const original=inserted.toString();
  const insert=alignIndent(original,prefix,tabSize);
  if(insert!==original)corrections.push({from:insertedFrom,to:insertedTo,insert});
 });
 // Stay in CodeMirror's paste transaction so selections, linewise copy,
 // clipboard distribution across cursors and undo retain their normal behavior.
 return multiline?[transaction,{changes:corrections,sequential:true,annotations:isolateHistory.of('full')}]:transaction;
});
