import {EditorSelection} from '@codemirror/state';
import {isComposing} from './composition.js';

// A tall preview can put the rendered text several rows away from the editor's
// estimated Y position. Hit-test the actual visual row when it is on screen.
function positionOnRow(view,line,x,y) {
 const doc=line.ownerDocument,box=line.getBoundingClientRect();
 const left=Math.max(0,box.left),right=Math.min(doc.documentElement.clientWidth,box.right);
 if(right<=left)return null;
 x=Math.max(left+1,Math.min(right-1,x));
 if(doc.elementFromPoint(x,y)?.closest('.cm-line')!==line)return null;
 const caret=doc.caretPositionFromPoint?.(x,y);
 const range=caret?null:doc.caretRangeFromPoint?.(x,y);
 const node=caret?.offsetNode??range?.startContainer;
 if(!node||!line.contains(node))return null;
 const element=node.nodeType===1?node:node.parentElement;
 if(element.closest('[contenteditable=false]')?.closest('.cm-line'))return null;
 return view.posAtDOM(node,caret?.offset??range.startOffset);
}

export function moveOnRenderedLine(view, direction, extend) {
 if(isComposing(view)||view.state.selection.ranges.length!==1)return false;
 const start=view.state.selection.main,vertical=direction==='up'||direction==='down';
 if(vertical&&!extend&&!start.empty)return false;
 const dom=view.domAtPos(start.head,start.assoc<0?-1:1).node;
 const line=(dom.nodeType===1?dom:dom.parentElement).closest('.cm-line');
 const caret=view.coordsAtPos(start.head,start.assoc||1);
 if(!line||!caret)return false;
 const bounds=line.getBoundingClientRect(),content=view.contentDOM.getBoundingClientRect();
 const middle=(caret.top+caret.bottom)/2;
 let pos,goal,assoc=start.assoc;
 if(vertical){
  const down=direction==='down',sign=down?1:-1;
  goal=start.goalColumn??(caret.left-content.left);
  const x=content.left+goal;
  const step=parseFloat(getComputedStyle(line).lineHeight)*view.scaleY;
  const y=middle+sign*step;
  if(y>bounds.top&&y<bounds.bottom){
   pos=positionOnRow(view,line,x,y);
   if(pos===start.head)pos=null;
  }
  if(pos==null){
   let next=down?line.nextElementSibling:line.previousElementSibling;
   while(next&&!next.matches('.cm-line')){
    // Leave virtualized and folded content to CodeMirror.
    if(next.matches('.cm-gap,.cm-foldPlaceholder'))return false;
    next=down?next.nextElementSibling:next.previousElementSibling;
   }
   if(!next)return false;
   const box=next.getBoundingClientRect();
   const inset=Math.min(box.height/2,parseFloat(getComputedStyle(next).lineHeight)*view.scaleY/2);
   pos=positionOnRow(view,next,x,down?box.top+inset:box.bottom-inset);
   if(pos==null){
    const from=view.posAtDOM(next,0),to=view.posAtDOM(next,next.childNodes.length);
    const native=view.moveVertically(start,down).head;
    if(native>=from&&native<=to)return false;
    const column=start.head-view.state.doc.lineAt(start.head).from;
    pos=Math.min(to,from+column);
   }
  }
  if(down?pos<=start.head:pos>=start.head)return false;
  assoc=down?1:-1;
 }else{
  const right=direction==='right';
  pos=positionOnRow(view,line,right?bounds.right:bounds.left,middle);
  if(pos==null)return false;
  assoc=right?-1:1;
 }
 const selection=extend?EditorSelection.range(start.anchor,pos,goal,undefined,assoc):EditorSelection.cursor(pos,assoc,undefined,goal);
 view.dispatch({selection,scrollIntoView:true,userEvent:'select.keyboard'});
 return true;
}
