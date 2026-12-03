import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorState,EditorSelection} from '@codemirror/state';
import {markdown,markdownLanguage} from '@codemirror/lang-markdown';
import {history,undo} from '@codemirror/commands';
import {continueListItem,orderedListNumbering} from '../src/web/list-edit.mjs';
import {decodeSource,encodeSource,sourceExtensions,selectedMarkdown} from '../src/web/source.mjs';

function editor(raw,options={}){
 const source=sourceExtensions(decodeSource(raw));
 let state=EditorState.create({
  doc:decodeSource(raw).text,extensions:[source.extensions,history(),markdown({base:markdownLanguage}),EditorState.allowMultipleSelections.of(true),EditorState.readOnly.of(!!options.readOnly)]
 });
 return {
  get state(){return state;},
  dispatch(tr){state=tr.state;},
  raw(){return encodeSource(state.doc.toString(),state.field(source.field));},
  select(...ranges){state=state.update({selection:EditorSelection.create(ranges)}).state;},
  enter(line,column){
   const row=state.doc.line(line);
   this.select(EditorSelection.cursor(column===undefined?row.to:row.from+column));
   return continueListItem(this);
  },
  number(){const result=orderedListNumbering(state);if(result.changes?.length)state=state.update({changes:result.changes}).state;return result;},
  copy(){return selectedMarkdown(state,state.field(source.field));}
 };
}

test('list continuation keeps original whitespace, increments its own marker and leaves siblings untouched',()=>{
 const raw='\ufeff9) [X] 第一项  \r\n2) 第二项\n\n结尾';
 const e=editor(raw);
 assert.equal(e.enter(1),true);
 assert.equal(e.raw(),'\ufeff9) [X] 第一项  \n10) [ ] \r\n2) 第二项\n\n结尾');
 assert.equal(undo(e),true);
 assert.equal(e.raw(),raw);
});

test('empty items exit, nested task markers reset, and ordinary continuation does not create a sibling marker',()=>{
 const nested=editor('- [x] 父级\n  - [x] 子项');
 assert.equal(nested.enter(2),true);
 assert.equal(nested.raw(),'- [x] 父级\n  - [x] 子项\n  - [ ] ');
 assert.equal(nested.enter(3),true);
 assert.equal(nested.raw(),'- [x] 父级\n  - [x] 子项\n- [ ] ');
 assert.equal(nested.enter(3),true);
 assert.equal(nested.raw(),'- [x] 父级\n  - [x] 子项\n');

 const ordinary=editor('1. 第一项\n普通续行\n2. 第二项');
 assert.equal(ordinary.enter(2),true);
 assert.equal(ordinary.raw(),'1. 第一项\n普通续行\n\n2. 第二项');
 const loose=editor('- 第一\n\n- 第二');
 assert.equal(loose.enter(3),false);
 const fence=editor('- 名称\n  ```text\n  - 文本');
 assert.equal(fence.enter(3),false);
 const readOnly=editor('- 项目',{readOnly:true});
 assert.equal(readOnly.enter(1),false);
});

test('renumber only direct items in the current list, preserving punctuation, padding, nesting and EOLs',()=>{
 const raw='\ufeff03) 甲\r\n07) 乙\n    - 子项\r09) 丙\n\n- 段落';
 const e=editor(raw);
 e.select(EditorSelection.cursor(1));
 assert.equal(e.number().changedLists,1);
 assert.equal(e.raw(),'\ufeff03) 甲\r\n04) 乙\n    - 子项\r05) 丙\n\n- 段落');
 assert.equal(undo(e),true);
 assert.equal(e.raw(),raw);
});

test('renumber selected line ranges without crossing separate lists or affecting unselected lines',()=>{
 const raw='1. 第一\n5. 第二\n8. 第三\n9. 第四\n\n> 4) 一\n> 8) 二';
 const e=editor(raw);
 e.select(EditorSelection.range(1,e.state.doc.line(4).from),EditorSelection.range(e.state.doc.line(6).from,e.state.doc.length));
 assert.equal(e.number().changedLists,2);
 assert.equal(e.raw(),'1. 第一\n2. 第二\n3. 第三\n9. 第四\n\n> 4) 一\n> 5) 二');
});

test('wider numbering preserves nested content columns when padding allows, and otherwise leaves the list intact',()=>{
 const padded=editor('9. 一\n2.  二\n    - 子项');
 assert.equal(padded.number().changes.length,1);
 assert.equal(padded.raw(),'9. 一\n10. 二\n    - 子项');
 const risky=editor('9. 一\n2. 二\n   - 子项');
 const before=risky.raw();
 assert.match(risky.number().error,/缩进/);
 assert.equal(risky.raw(),before);
});

test('copy selected Markdown includes markup and exact separators for multiple selections',()=>{
 const e=editor('\ufeff**粗体**\r\n[链接](note.md)\n未选中\r末行');
 e.select(EditorSelection.range(0,e.state.doc.line(3).from),EditorSelection.range(e.state.doc.line(4).from,e.state.doc.length));
 const before=e.raw();
 assert.equal(e.copy(),'**粗体**\r\n[链接](note.md)\n\r\n末行');
 assert.equal(e.raw(),before);
});
