import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorSelection,EditorState} from '@codemirror/state';
import {history,undo,redo,undoDepth} from '@codemirror/commands';
import {duplicateLines,moveLines} from '../src/web/line-edit.mjs';
import {decodeSource,encodeSource,sourceExtensions} from '../src/web/source.mjs';
import {dispatchWithSelection,selectionHistory} from '../src/web/selection-history.mjs';

function editor(raw,selection){
 const metadata=decodeSource(raw),source=sourceExtensions(metadata);
 let state=EditorState.create({doc:metadata.text,selection,extensions:[
  EditorState.allowMultipleSelections.of(true),history(),selectionHistory,source.extensions
 ]});
 const view={
  get state(){return state;},
  metadata:()=>state.field(source.field),
  snapshot:()=>[encodeSource(state.doc.toString(),view.metadata()),state.selection.toJSON()],
  dispatch:tr=>dispatchWithSelection([tr],view),
  update(transactions){for(const tr of transactions){assert.equal(tr.startState,state);state=tr.state;}},
  apply(spec){view.dispatch(state.update(spec));}
 };
 return view;
}

test('repeated undo and redo restore both directions of moved and copied blocks',()=>{
 for(const change of [moveLines,duplicateLines])for(const direction of [-1,1]){
  const view=editor('\ufeff一\r\n第2行\n三\r第4行\r\n五',EditorSelection.create([
   EditorSelection.range(5,2),EditorSelection.range(8,10)
  ],1));
  const before=view.snapshot();
  view.apply(change(view.state,view.metadata(),direction));
  const after=view.snapshot();
  assert.notEqual(before[0],after[0]);
  view.apply({selection:{anchor:0},userEvent:'select.pointer'});
  for(let i=0;i<4;i++){
   assert.ok(undo(view));assert.deepEqual(view.snapshot(),before);
   assert.ok(redo(view));assert.deepEqual(view.snapshot(),after);
   assert.equal(undoDepth(view.state),1);
  }
 }
});

test('a replacement and continued typing remain grouped with the final cursor on redo',()=>{
 const view=editor('前文\r\n旧值\n后文',{anchor:5,head:3});
 const before=view.snapshot();
 for(const letter of ['你','好','呀'])view.apply({...view.state.replaceSelection(letter),userEvent:'input.type'});
 const after=view.snapshot();
 assert.equal(after[0],'前文\r\n你好呀\n后文');
 assert.equal(undoDepth(view.state),1);
 assert.ok(undo(view));assert.deepEqual(view.snapshot(),before);
 assert.ok(redo(view));assert.deepEqual(view.snapshot(),after);
 assert.ok(undo(view));assert.deepEqual(view.snapshot(),before);
});

test('independent undo groups retain their own caret through a full undo/redo sequence',()=>{
 const view=editor('甲\n乙\n丙',{anchor:3,head:2});
 const states=[view.snapshot()];
 for(const change of [duplicateLines,moveLines,duplicateLines,moveLines]){
  view.apply(change(view.state,view.metadata(),change===moveLines?-1:1));
  states.push(view.snapshot());
 }
 for(let i=states.length-2;i>=0;i--){assert.ok(undo(view));assert.deepEqual(view.snapshot(),states[i]);}
 assert.equal(undo(view),false);
 for(const state of states.slice(1)){assert.ok(redo(view));assert.deepEqual(view.snapshot(),state);}
 assert.equal(redo(view),false);
});
