import {foldedRanges} from '@codemirror/language';
import {blockPreview} from './block-preview.js';
import {scientificPreview} from './scientific-preview.js';

export function selectionComponents(state){
 const names=new Set();
 const previews=[state.field(blockPreview,false),state.field(scientificPreview,false)];
 const folds=foldedRanges(state);
 for(const {from,to,empty} of state.selection.ranges){
  if(empty)continue;
  folds.between(from,to,(start,end)=>{if(start<to&&end>from)names.add('折叠内容');});
  // An inline image widget is attached to the end of its source line.
  const first=state.doc.lineAt(from).from,last=state.doc.lineAt(to).to;
  for(const decorations of previews)decorations?.between(first,last,(start,end,decoration)=>{
   const part=decoration.spec.selectionComponent;
   if(!part)return;
   const begin=start+(part.offset??0),finish=part.length===undefined?end:begin+part.length;
   if(begin<to&&finish>from)names.add(part.name);
  });
 }
 return [...names];
}
