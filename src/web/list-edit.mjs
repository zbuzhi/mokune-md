import {EditorSelection} from '@codemirror/state';
import {ensureSyntaxTree} from '@codemirror/language';
import {isolateHistory} from '@codemirror/commands';

function ancestor(node,name){
 for(let current=node;current;current=current.parent)if(current.name===name)return current;
 return null;
}
function markerAt(doc,item){
 const from=item.getChild('ListMark')?.from;
 if(from===undefined)return null;
 const line=doc.lineAt(from);
 const match=/^(?:(\d{1,9})([.)])|([-+*]))([ \t]+|$)(?:\[([ xX])\]([ \t]+|$))?/.exec(doc.sliceString(from,line.to));
 if(!match)return null;
 const [,number,delimiter,bullet,space,task,taskSpace]=match;
 return {line,from,number,delimiter,bullet,space,task,taskSpace,to:from+match[0].length};
}
function numbered(marker,number){
 return String(number).padStart(marker.number.length,'0');
}
function nextMarker(marker){
 const digits=marker.number&&Number(marker.number)<999999999?numbered(marker,Number(marker.number)+1):marker.number;
 const prefix=marker.number?digits+marker.delimiter:marker.bullet;
 return prefix+(marker.space||' ')+(marker.task!==undefined?'[ ]'+(marker.taskSpace||' '):'');
}

export function continueListItem({state,dispatch}){
 if(state.readOnly||state.selection.ranges.length!==1||!state.selection.main.empty)return false;
 const {doc}=state,pos=state.selection.main.head,line=doc.lineAt(pos);
 const tree=ensureSyntaxTree(state,line.to,12);
 const nonBlank=/[^ \t]/.exec(line.text);
 if(!tree||!nonBlank)return false;
 const end=line.from+line.text.trimEnd().length;
 const node=tree.resolveInner(end,-1),item=ancestor(node,'ListItem');
 if(!item||ancestor(node,'FencedCode')||ancestor(node,'CodeBlock'))return false;
 const marker=markerAt(doc,item);
 if(!marker)return false;
 if(marker.line.number!==line.number){
  if(pos!==line.to||ancestor(node,'Blockquote'))return false;
  const insert='\n'+line.text.slice(0,nonBlank.index);
  dispatch(state.update({changes:{from:pos,insert},selection:{anchor:pos+insert.length},
   annotations:isolateHistory.of('full'),userEvent:'input',scrollIntoView:true}));
  return true;
 }
 if(pos<marker.to)return false;
 const prefix=doc.sliceString(line.from,marker.from);
 const empty=!doc.sliceString(marker.to,line.to).trim();
 const first=item.parent.getChild('ListItem'),second=item.parent.getChild('ListItem','ListItem');
 if(!empty&&first&&second){
  const preceding=doc.lineAt(first.to),blank=!(preceding.text.replace(/[ \t>]/g,''));
  // Let the Markdown editor carry on the existing blank-line style of loose lists.
  if(doc.lineAt(second.from).number>preceding.number+(blank?0:1))return false;
 }
 let from=pos,insert='\n'+prefix+nextMarker(marker);
 if(empty){
  from=marker.from;insert='';
  const outer=ancestor(item.parent,'ListItem'),parent=outer&&markerAt(doc,outer);
  if(parent){
   const parentPrefix=doc.sliceString(parent.line.from,parent.from);
   // Leave nesting across quote boundaries to the Markdown continuation command.
   if(prefix.replace(/[ \t]/g,'')!==parentPrefix.replace(/[ \t]/g,''))return false;
   from=line.from;insert=parentPrefix+nextMarker(parent);
  }
 }
 dispatch(state.update({changes:{from,to:pos,insert},selection:{anchor:from+insert.length},
  annotations:isolateHistory.of('full'),userEvent:'input',scrollIntoView:true}));
 return true;
}

export function orderedListNumbering(state){
 const {doc,selection}=state;
 const selected=selection.ranges.filter(range=>!range.empty).map(range=>({
  from:doc.lineAt(range.from).number,to:doc.lineAt(range.to-1).number
 }));
 const tree=ensureSyntaxTree(state,doc.length,45);
 if(!tree)return {error:'文稿仍在解析，请稍后重新编号。'};
 const lists=new Map();
 function add(list,marker){
  if(!marker?.number)return;
  if(!lists.has(list.from))lists.set(list.from,new Map());
  lists.get(list.from).set(marker.from,marker);
 }
 function collect(list){
  let ordinal=0;
  for(let item=list.firstChild;item;item=item.nextSibling){
   if(item.name!=='ListItem')continue;
   ordinal++;
   const marker=markerAt(doc,item);
   if(!marker||selected.length&&!selected.some(range=>range.from<=marker.line.number&&range.to>=marker.line.number))continue;
   add(list,{...marker,ordinal,multiline:item.to>marker.line.to});
  }
 }
 if(selected.length){
  const from=doc.line(selected[0].from).from,to=doc.line(selected.at(-1).to).to;
  tree.iterate({from,to,enter(node){if(node.name==='OrderedList')collect(node.node);}});
 }else{
  const cursor=selection.main.head,line=doc.lineAt(cursor);
  const list=ancestor(tree.resolveInner(cursor,-1),'OrderedList')??
   ancestor(tree.resolveInner(Math.min(line.to,cursor+1),1),'OrderedList');
  if(list)collect(list);
 }
 const changes=[];
 let changedLists=0;
 for(const group of lists.values()){
  const before=changes.length;
  const items=[...group.values()];
  let expected=0,previous=-2;
  for(const item of items){
   expected=item.ordinal===previous+1?expected+1:Number(item.number);
   previous=item.ordinal;
   if(expected>999999999)return {error:'编号超出 Markdown 支持的九位数字范围。'};
   const insert=numbered(item,expected);
   if(insert===item.number)continue;
   const extra=insert.length-item.number.length;
   if(extra&&item.multiline){
    if(!/^ +$/.test(item.space)||item.space.length<=extra)return {error:'编号变宽可能改变续行或子列表的缩进，请先检查该列表。'};
    // Preserve the content column when the original marker has extra padding.
    changes.push({from:item.from,to:item.from+item.number.length+1+extra,insert:insert+item.delimiter});
   }else changes.push({from:item.from,to:item.from+item.number.length,insert});
  }
  if(changes.length>before)changedLists++;
 }
 return {changes:changes.sort((a,b)=>a.from-b.from),lists:lists.size,changedLists};
}
