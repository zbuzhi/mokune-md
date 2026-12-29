import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState,EditorSelection} from '@codemirror/state';
import {EditorView,Decoration} from '@codemirror/view';
import {deleteCharBackward,deleteCharForward,history,undo,redo} from '@codemirror/commands';
import {deleteByWord,protectGlyphs} from '../src/web/word-navigation.js';
import {decodeSource,sourceExtensions,encodeSource} from '../src/web/source.mjs';

function editor(raw,selection,extensions=[]){
 const metadata=decodeSource(raw),source=sourceExtensions(metadata);
 let state=EditorState.create({doc:metadata.text,selection,extensions:[
  source.extensions,EditorState.allowMultipleSelections.of(true),history(),protectGlyphs,extensions
 ]});
 return {
  get state(){return state;},
  dispatch(spec){state=(spec.startState?spec:state.update(spec)).state;},
  raw:()=>encodeSource(state.doc.toString(),state.field(source.field))
 };
}

test('deleting at every UTF-16 column preserves complete glyphs and restores the exact historical caret',()=>{
 const raw='\ufeff中👩🏽‍💻文 e\u0301\r\n\r𠀀abc\n末',text=decodeSource(raw).text;
 for(const forward of [false,true]){
  for(let at=0;at<=text.length;at++){
   const view=editor(raw,{anchor:at});
   assert.ok(deleteByWord(view,forward));
   const deleted=view.raw(),result=view.state.selection.toJSON();
   assert.ok(deleted.isWellFormed());
   assert.ok(!deleted.includes('\u200d')||deleted.includes('👩🏽‍💻'));
   if(deleted===raw){assert.equal(undo(view),false);continue;}
   assert.ok(undo(view));assert.equal(view.raw(),raw);assert.equal(view.state.selection.main.head,at);
   assert.ok(redo(view));assert.equal(view.raw(),deleted);assert.deepEqual(view.state.selection.toJSON(),result);
  }
 }
});

test('Backspace and Delete remove one visible character from every interior UTF-16 column',()=>{
 for(const glyph of ['👩🏽‍💻','👨‍👩‍👧‍👦','🇨🇳','✈️','1️⃣','𠀀','e\u0301','가']){
  for(const command of [deleteCharBackward,deleteCharForward]){
   const raw='\ufeff甲'+glyph+'乙\r\n末\n';
   const start=command===deleteCharBackward?2:1;
   for(let pos=start;pos<start+glyph.length;pos++){
    const view=editor(raw,{anchor:pos});
    assert.ok(command(view));assert.equal(view.raw(),'\ufeff甲乙\r\n末\n');
    assert.equal(view.state.selection.main.head,1);
    assert.ok(undo(view));assert.equal(view.raw(),raw);assert.equal(view.state.selection.main.head,pos);
    assert.ok(redo(view));assert.equal(view.raw(),'\ufeff甲乙\r\n末\n');
   }
  }
 }
});

test('partial glyph selections and overlapping carets delete once, then undo with their direction',()=>{
 const raw='甲👩🏽‍💻乙\r\nA\u0301B';
 for(const ranges of [
  [EditorSelection.range(6,3),EditorSelection.range(11,10)],
  [EditorSelection.cursor(2),EditorSelection.cursor(6),EditorSelection.cursor(12)]
 ]){
  const selection=EditorSelection.create(ranges,ranges.length-1);
  const view=editor(raw,selection);
  deleteCharBackward(view);
  assert.equal(view.raw(),'甲乙\r\nB');
  assert.deepEqual(view.state.selection.ranges.map(r=>r.head),[1,3]);
  assert.equal(view.state.selection.mainIndex,1);
  assert.ok(undo(view));assert.equal(view.raw(),raw);assert.ok(view.state.selection.eq(selection));
 }
});

test('the glyph guard leaves indentation, line joins and read-only behavior to the editor',()=>{
 const view=editor('    code\r\n末',{anchor:4});
 deleteCharBackward(view);assert.equal(view.raw(),'  code\r\n末');
 view.dispatch({selection:{anchor:6}});
 deleteCharForward(view);assert.equal(view.raw(),'  code末');
 const locked=editor('e\u0301',{anchor:2},EditorState.readOnly.of(true));
 assert.equal(deleteCharBackward(locked),false);assert.equal(locked.raw(),'e\u0301');
});

test('overlapping deletions within a word collapse cleanly and undo restores both cursors',()=>{
 const selection=EditorSelection.create([EditorSelection.cursor(3),EditorSelection.cursor(4)],1);
 const view=editor('今天中文文稿',selection);
 deleteByWord(view,false);
 assert.equal(view.raw(),'今天文稿');assert.equal(view.state.selection.ranges.length,1);
 assert.equal(view.state.selection.main.head,2);
 assert.ok(undo(view));assert.equal(view.raw(),'今天中文文稿');assert.ok(view.state.selection.eq(selection));
});

test('atomic preview boundaries and read-only constraints are respected',()=>{
 const raw='前中文文稿后';
 const atoms=EditorView.atomicRanges.of(()=>Decoration.set([Decoration.replace({}).range(1,5)]));
 const view=editor(raw,{anchor:1},atoms);
 deleteByWord(view,true);assert.equal(view.raw(),'前后');
 assert.ok(undo(view));assert.equal(view.raw(),raw);assert.equal(view.state.selection.main.head,1);
 const locked=editor(raw,{anchor:1},EditorState.readOnly.of(true));
 assert.equal(deleteByWord(locked,true),false);assert.equal(locked.raw(),raw);
});
