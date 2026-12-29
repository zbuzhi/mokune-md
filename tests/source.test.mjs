import test from 'node:test';
import assert from 'node:assert/strict';
import {EditorSelection,EditorState,Transaction} from '@codemirror/state';
import {history,undo,redo,isolateHistory} from '@codemirror/commands';
import {preservePasteIndent} from '../src/web/paste-indent.mjs';
import {decodeSource,encodeSource,sourceExtensions} from '../src/web/source.mjs';

function editor(raw) {
  const metadata=decodeSource(raw),source=sourceExtensions(metadata);
  let state=EditorState.create({doc:metadata.text,extensions:[source.extensions,history(),preservePasteIndent,EditorState.tabSize.of(4),EditorState.allowMultipleSelections.of(true)]});
  return {
    get state(){return state;},
    dispatch(tr){state=tr.state||state.update(tr).state;},
    change(changes,userEvent='input.type'){this.dispatch(state.update({changes,userEvent}));},
    raw(){return encodeSource(state.doc.toString(),state.field(source.field));}
  };
}

for(const [name,raw]of [
 ['LF','# 你好\n\n- [x] task  \n'],['CRLF','---\r\ntitle: 文稿\r\n---\r\n\r\n# 中文  \r\n'],
 ['BOM','\uFEFF# 中文\r\n\r\n尾随空格  '],['mixed','a\r\nb\nc\rd\r\n'],
 ['unknown',':::custom\n<custom-tag a="b">内容</custom-tag>\n:::'],['no-final-newline','普通文稿，没有末尾换行'],
 ['empty',''],['emoji','# 中文 👩🏽‍💻\n\nA😀B\r\n'],
 ])test(`no-op byte identity: ${name}`,()=>{assert.deepEqual(Buffer.from(editor(raw).raw()),Buffer.from(raw));});

test('local edit preserves untouched mixed line endings and trailing spaces',()=>{
 const e=editor('\uFEFF# 中文\r\n\r\n- item  \n\tcode\r末尾');
 const from=e.state.doc.toString().indexOf('item');e.change({from,to:from+4,insert:'项目'});
 assert.equal(e.raw(),'\uFEFF# 中文\r\n\r\n- 项目  \n\tcode\r末尾');
});
test('new lines use dominant convention',()=>{const e=editor('a\r\nb\r\nc\n');e.change({from:1,insert:'\n新行'});assert.equal(e.raw(),'a\r\n新行\r\nb\r\nc\n');});
test('undo restores deleted mixed line endings exactly; redo restores edited content',()=>{
 const original='\uFEFFa\r\nb\nc\rd\r\n';const e=editor(original);
 e.change({from:1,to:6,insert:'合并\n新行'});const edited=e.raw();assert.notEqual(edited,original);
 assert.equal(undo(e),true);assert.equal(e.raw(),original);assert.equal(redo(e),true);assert.equal(e.raw(),edited);
});
test('grouped typing and grouped line deletion restore the earliest metadata',()=>{
 const original='a\r\n\nb\rc';const e=editor(original);
 e.change({from:2,to:3,insert:''},'delete.backward');e.change({from:1,to:2,insert:''},'delete.backward');
 const edited=e.raw();assert.equal(undo(e),true);assert.equal(e.raw(),original);assert.equal(redo(e),true);assert.equal(e.raw(),edited);
});
test('multiple selections preserve line ending positions',()=>{
 const e=editor('a\r\nb\nc\r');e.change([{from:1,insert:'中\n文'},{from:4,to:5,insert:'C'}]);
 assert.equal(e.raw(),'a中\r\n文\r\nb\nC\r');
});
test('a large insertion and a separate line join preserve BOM, mixed endings and undo',()=>{
 const original='\uFEFF头\r\n甲\n乙\r尾\r\n',e=editor(original);
 const lines='新\n'.repeat(150000);
 e.change([{from:2,insert:lines},{from:5,to:6,insert:''}],'input.paste');
 const edited='\uFEFF头\r\n'+'新\r\n'.repeat(150000)+'甲\n乙尾\r\n';
 assert.ok(e.raw()===edited);
 assert.ok(undo(e));assert.equal(e.raw(),original);
 assert.ok(redo(e));assert.ok(e.raw()===edited);
});
test('unrelated display transactions never change raw source',()=>{
 const raw='\uFEFFa\r\nb\nc\r';const e=editor(raw);
 e.dispatch(e.state.update({selection:{anchor:3},annotations:Transaction.addToHistory.of(false)}));assert.equal(e.raw(),raw);
});

test('multiline paste aligns copied list indentation and retains relative nesting, blank lines and raw line endings',()=>{
 const old='\uFEFF# 列表\r\n  \r\n结尾  \n';
 const e=editor(old),position=e.state.doc.line(2).to;
 e.change({from:position,insert:'    - 一  \n      - 子项\n\n    - 二'},'input.paste');
 assert.equal(e.raw(),'\uFEFF# 列表\r\n  - 一  \r\n    - 子项\r\n\r\n  - 二\r\n结尾  \n');
 assert.equal(undo(e),true);assert.equal(e.raw(),old);
 assert.equal(redo(e),true);assert.match(e.raw(),/    - 子项/);
});

test('pasting nested code aligns visual tab stops and preserves tabs when they still align',()=>{
 const e=editor('    ');e.change({from:4,insert:'\touter\n\t\tinner\n\t  child'},'input.paste');
 assert.equal(e.raw(),'    outer\n    \tinner\n      child');
 const shifted=editor('  ');shifted.change({from:2,insert:'  outer\n\tinner'},'input.paste');
 assert.equal(shifted.raw(),'  outer\n    inner');
 const shiftedTab=editor(' ');shiftedTab.change({from:1,insert:'  outer\n\tinner'},'input.paste');
 assert.equal(shiftedTab.raw(),' outer\n   inner');
});

test('paste preserves source at column one, mid-line, and for a single line',()=>{
 const e=editor('前缀 文稿');
 e.change({from:0,insert:'    code\n      nested\n'},'input.paste');
 assert.equal(e.raw(),'    code\n      nested\n前缀 文稿');
 const mid=e.state.doc.line(3).from+2;
 e.change({from:mid,insert:'A\n  B'},'input.paste');
 assert.match(e.raw(),/前缀A\n  B 文稿$/);
 const single=editor('  ');single.change({from:2,insert:'    A'},'input.paste');
 assert.equal(single.raw(),'      A');
});

test('multicursor paste aligns each destination and undo excludes prior typing',()=>{
 const e=editor('\uFEFF  \r\n    ');
 e.change({from:0,insert:'#\n'});
 const prior=e.raw(),positions=[e.state.doc.line(2).to,e.state.doc.line(3).to];
 e.dispatch({selection:EditorSelection.create(positions.map(p=>EditorSelection.cursor(p)),1)});
 const change=e.state.replaceSelection('x\n  y');
 e.dispatch(e.state.update(change,{userEvent:'input.paste'}));
 assert.equal(e.raw(),'\uFEFF#\r\n  x\r\n    y\r\n    x\r\n      y');
 assert.deepEqual(e.state.selection.ranges.map(r=>r.head),[11,25]);
 assert.equal(undo(e),true);assert.equal(e.raw(),prior);
 assert.equal(undo(e),true);assert.equal(e.raw(),'\uFEFF  \r\n    ');
});
