import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorSelection,EditorState} from '@codemirror/state';
import {history,undo,redo} from '@codemirror/commands';
import {editWholeLines,currentLinesText,moveLines,duplicateLines,logicalLineBoundary} from '../src/web/line-edit.mjs';
import {decodeSource,encodeSource,sourceExtensions} from '../src/web/source.mjs';

function editor(raw,{readOnly=false}={}){
 const metadata=decodeSource(raw),source=sourceExtensions(metadata);
 let state=EditorState.create({doc:metadata.text,extensions:[source.extensions,history(),EditorState.readOnly.of(readOnly),EditorState.allowMultipleSelections.of(true)]});
 return {
  get state(){return state;},
  dispatch(tr){state=tr.state;},
  raw(){return encodeSource(state.doc.toString(),state.field(source.field));},
  select(ranges,main=0){this.dispatch(state.update({selection:EditorSelection.create(ranges,main)}));},
  edit(command){
   const change=editWholeLines(state,command);
   if(change)this.dispatch(state.update(change));
   return !!change;
  },
  copy(){return currentLinesText(state,state.field(source.field));},
  duplicate(direction=1){
   const change=duplicateLines(state,state.field(source.field),direction);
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

test('duplicate above keeps reverse selections in the copy, including disjoint blocks at EOF',()=>{
 const raw='\ufeff甲\r\n乙  \n丙\r正文\n末尾',e=editor(raw);
 const from=e.state.doc.line(2).from,to=e.state.doc.line(4).from,tail=e.state.doc.length;
 e.select([EditorSelection.range(to,from),EditorSelection.cursor(tail)],1);
 const before=e.state.selection;
 assert.ok(e.duplicate(-1));
 assert.equal(e.raw(),'\ufeff甲\r\n乙  \n丙\r乙  \n丙\r正文\n末尾\n末尾');
 assert.equal(e.state.selection.mainIndex,1);
 assert.deepEqual(e.state.selection.ranges.map(r=>[r.anchor,r.head]),[[to,from],[tail+6,tail+6]]);
 const edited=e.raw();assert.ok(undo(e));assert.equal(e.raw(),raw);assert.ok(e.state.selection.eq(before));
 assert.ok(redo(e));assert.equal(e.raw(),edited);
 const blank=editor('');assert.ok(blank.duplicate(-1));assert.equal(blank.raw(),'\n');assert.equal(blank.state.selection.main.head,0);
 assert.equal(editor(raw,{readOnly:true}).duplicate(-1),false);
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

test('whole-line selection preserves direction and excludes an endpoint at the next line start',()=>{
 const e=editor('前\r\n一二\n最后',{readOnly:true});
 e.select([EditorSelection.range(5,3)]);
 assert.ok(e.edit('selectWholeLines'));
 assert.deepEqual([e.state.selection.main.anchor,e.state.selection.main.head],[5,2]);
 for(const id of ['deleteWholeLines','insertLineAbove','insertLineBelow'])assert.equal(e.edit(id),false);
 assert.equal(e.raw(),'前\r\n一二\n最后');
});

test('line delete removes separated blocks in one undo and restores original mixed separators',()=>{
 const raw='\ufeff一\r\n二\n三\r四\n五',e=editor(raw);
 e.select([EditorSelection.cursor(2),EditorSelection.cursor(8)],1);
 assert.ok(e.edit('deleteWholeLines'));
 assert.equal(e.raw(),'\ufeff一\r\n三\r四');
 assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[2,5]);
 assert.equal(e.state.selection.mainIndex,1);
 assert.ok(undo(e));assert.equal(e.raw(),raw);
 assert.ok(redo(e));assert.equal(e.raw(),'\ufeff一\r\n三\r四');
});

test('line delete handles whole document, empty file and final empty line',()=>{
 for(const raw of ['一行','\ufeff一行\r\n次行','a\n']){
  const e=editor(raw);e.select([EditorSelection.range(0,e.state.doc.length)]);
  assert.ok(e.edit('deleteWholeLines'));assert.equal(e.raw(),raw.startsWith('\ufeff')?'\ufeff':'');
  assert.equal(e.edit('deleteWholeLines'),false);
  assert.ok(undo(e));assert.equal(e.raw(),raw);
 }
 const e=editor('x\r\n');e.select([EditorSelection.cursor(2)]);
 assert.ok(e.edit('deleteWholeLines'));assert.equal(e.raw(),'x');
});

test('blank lines at adjacent cursors inherit their own indentation and keep the main cursor',()=>{
 for(const above of [true,false]){
  const raw='\ufeff\t第一\r\n  下一\n末尾',e=editor(raw);
  e.select([EditorSelection.cursor(2),EditorSelection.cursor(7)],1);
  assert.ok(e.edit(above?'insertLineAbove':'insertLineBelow'));
  assert.equal(e.raw(),above?'\ufeff\t\r\n\t第一\r\n  \r\n  下一\n末尾':'\ufeff\t第一\r\n\t\r\n  下一\r\n  \n末尾');
  assert.deepEqual(e.state.selection.ranges.map(r=>e.state.doc.lineAt(r.head).text),['\t','  ']);
  assert.equal(e.state.selection.mainIndex,1);
  assert.ok(undo(e));assert.equal(e.raw(),raw);
 }
});

test('blank line commands use the edges of a multiline selection and allow an empty document',()=>{
 for(const above of [true,false]){
  const id=above?'insertLineAbove':'insertLineBelow',e=editor(' a\n\tb\nc');
  e.select([EditorSelection.range(6,1)]);
  assert.ok(e.edit(id));assert.equal(e.raw(),above?' \n a\n\tb\nc':' a\n\tb\n\t\nc');
  const empty=editor('');assert.ok(empty.edit(id));assert.equal(empty.raw(),'\n');
  assert.equal(empty.state.selection.main.head,above?0:1);
 }
});

test('join selected lines preserves direction, adjacent Chinese text, and exact mixed endings on undo',()=>{
 const raw='\ufeff中文  \r\n  下一行\nEnglish\r words\r\n末行',e=editor(raw);
 const end=e.state.doc.line(5).from;
 e.select([EditorSelection.range(end,1)]);
 assert.ok(e.edit('joinLines'));
 assert.equal(e.raw(),'\ufeff中文下一行English words\r\n末行');
 assert.ok(e.state.selection.main.anchor>e.state.selection.main.head);
 assert.ok(undo(e));assert.equal(e.raw(),raw);
 assert.deepEqual([e.state.selection.main.anchor,e.state.selection.main.head],[end,1]);
});

test('join at multiple cursors handles blank lines once, end-of-document and read-only',()=>{
 const e=editor('  one\n  \n   two\nlast');
 e.select([EditorSelection.cursor(2),EditorSelection.cursor(7)]);
 assert.ok(e.edit('joinLines'));assert.equal(e.raw(),'  one two\nlast');
 assert.ok(undo(e));assert.equal(e.raw(),'  one\n  \n   two\nlast');
 e.select([EditorSelection.cursor(e.state.doc.length)]);
 assert.equal(e.edit('joinLines'),false);
 assert.equal(editor('a\nb',{readOnly:true}).edit('joinLines'),false);
});
