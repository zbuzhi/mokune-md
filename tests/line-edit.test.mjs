import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorSelection,EditorState} from '@codemirror/state';
import {history,undo,redo} from '@codemirror/commands';
import {currentLinesText,moveLines,duplicateLinesDown,logicalLineBoundary} from '../src/web/line-edit.mjs';
import {decodeSource,encodeSource,sourceExtensions} from '../src/web/source.mjs';

function editor(raw,{readOnly=false}={}){
 const metadata=decodeSource(raw),source=sourceExtensions(metadata);
 let state=EditorState.create({doc:metadata.text,extensions:[source.extensions,history(),EditorState.readOnly.of(readOnly),EditorState.allowMultipleSelections.of(true)]});
 return {
  get state(){return state;},
  dispatch(tr){state=tr.state;},
  raw(){return encodeSource(state.doc.toString(),state.field(source.field));},
  select(ranges,main=0){this.dispatch(state.update({selection:EditorSelection.create(ranges,main)}));},
  copy(){return currentLinesText(state,state.field(source.field));},
  duplicate(){
   const change=duplicateLinesDown(state,state.field(source.field));
   if(change)this.dispatch(state.update(change));
   return !!change;
  },
  move(direction){
   const change=moveLines(state,state.field(source.field),direction);
   if(change)this.dispatch(state.update(change));
   return !!change;
  }
 };
}

test('copy current line keeps blank and final lines and does not alter selection or source',()=>{
 const initial='\ufeff中文  \r\n\n末行😀',e=editor(initial);
 e.select([EditorSelection.cursor(1)]);
 assert.equal(e.copy(),'中文  \r\n');
 e.select([EditorSelection.cursor(e.state.doc.line(2).from)]);
 assert.equal(e.copy(),'\n');
 e.select([EditorSelection.cursor(e.state.doc.length)]);
 assert.equal(e.copy(),'末行😀');
 assert.equal(e.raw(),initial);
 const trailing=editor('a\r\n');
 trailing.select([EditorSelection.cursor(trailing.state.doc.length)]);
 assert.equal(trailing.copy(),'');
});

test('moving a reversed selection snaps to touched lines only and carries their separators',()=>{
 const raw='\ufeff甲\r\n乙  \n丙\r丁\n末尾',e=editor(raw);
 const from=e.state.doc.line(2).from,to=e.state.doc.line(4).from;
 e.select([EditorSelection.range(to,from)]);
 assert.equal(e.move(-1),true);
 assert.equal(e.raw(),'\ufeff乙  \n丙\r甲\r\n丁\n末尾');
 assert.deepEqual([e.state.selection.main.anchor,e.state.selection.main.head],[to-2,from-2]);
 assert.equal(undo(e),true);assert.equal(e.raw(),raw);
 assert.deepEqual([e.state.selection.main.anchor,e.state.selection.main.head],[to,from]);
 assert.equal(redo(e),true);assert.equal(e.raw(),'\ufeff乙  \n丙\r甲\r\n丁\n末尾');
});

test('moving final lines keeps EOF and leading BOM semantics, including a trailing empty line',()=>{
 const e=editor('\ufeffa\rb\r\nc');
 e.select([EditorSelection.cursor(e.state.doc.line(2).from)]);
 assert.equal(e.move(1),true);assert.equal(e.raw(),'\ufeffa\rc\r\nb');
 assert.equal(e.move(-1),true);assert.equal(e.raw(),'\ufeffa\rb\r\nc');
 const final=editor('a\r\nb\n');
 final.select([EditorSelection.cursor(final.state.doc.line(2).from)]);
 assert.equal(final.move(1),true);assert.equal(final.raw(),'a\r\n\nb');
 assert.equal(undo(final),true);assert.equal(final.raw(),'a\r\nb\n');
});

test('multiple line blocks preserve cursors at blocked boundaries and respect read-only state',()=>{
 const e=editor('a\r\nb\nc\rd\ne');
 e.select([EditorSelection.cursor(0),EditorSelection.cursor(4),EditorSelection.cursor(8)],1);
 assert.equal(e.move(-1),true);assert.equal(e.raw(),'a\r\nc\rb\ne\nd');
 assert.deepEqual(e.state.selection.ranges.map(range=>range.head),[0,2,6]);
 assert.equal(e.state.selection.mainIndex,1);
 assert.equal(undo(e),true);
 assert.equal(e.raw(),'a\r\nb\nc\rd\ne');
 const locked=editor('a\nb',{readOnly:true});
 locked.select([EditorSelection.cursor(2)]);
 assert.equal(locked.move(-1),false);
 assert.equal(locked.copy(),'b');
});

test('duplicating a reversed selected block keeps exact mixed EOLs and excludes the next line at its start',()=>{
 const raw='\ufeff甲\r\n乙  \n丙\r末尾',e=editor(raw);
 const from=e.state.doc.line(2).from,to=e.state.doc.line(4).from;
 e.select([EditorSelection.range(to,from)]);
 assert.equal(e.duplicate(),true);
 assert.equal(e.raw(),'\ufeff甲\r\n乙  \n丙\r乙  \n丙\r末尾');
 assert.deepEqual([e.state.selection.main.anchor,e.state.selection.main.head],[to+6,from+6]);
 assert.equal(undo(e),true);assert.equal(e.raw(),raw);
 assert.deepEqual([e.state.selection.main.anchor,e.state.selection.main.head],[to,from]);
 assert.equal(redo(e),true);assert.equal(e.raw(),'\ufeff甲\r\n乙  \n丙\r乙  \n丙\r末尾');
});

test('duplicate adjacent cursors once, preserve separate blocks and preserve missing final newline',()=>{
 const e=editor('a\r\nb\nc\rd');
 e.select([EditorSelection.cursor(0),EditorSelection.cursor(2),EditorSelection.cursor(7)],2);
 assert.equal(e.duplicate(),true);
 assert.equal(e.raw(),'a\r\nb\na\r\nb\nc\rd\r\nd');
 assert.deepEqual(e.state.selection.ranges.map(range=>range.head),[4,6,13]);
 assert.equal(e.state.selection.mainIndex,2);
 const blank=editor('a\r\n');blank.select([EditorSelection.cursor(2)]);
 assert.equal(blank.duplicate(),true);assert.equal(blank.raw(),'a\r\n\r\n');
 const locked=editor('a\nb',{readOnly:true});assert.equal(locked.duplicate(),false);
});

test('logical line boundaries honor the current head, preserve Shift anchors and keep the main range',()=>{
 const e=editor('   left\r\nright  \n尾行');
 e.select([EditorSelection.cursor(4),EditorSelection.range(11,9)],1);
 const from=logicalLineBoundary(e.state,false,true);
 assert.deepEqual(from.ranges.map(({anchor,head})=>[anchor,head]),[[4,0],[11,8]]);
 assert.equal(from.mainIndex,1);
 const ends=logicalLineBoundary(e.state,true,false);
 assert.deepEqual(ends.ranges.map(range=>range.head),[7,15]);
 assert.equal(e.raw(),'   left\r\nright  \n尾行');
});
