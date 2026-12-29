import test from 'node:test';import assert from 'node:assert/strict';import {textStats,wordCount,documentWordCount,selectionWordCount,selectionStats} from '../src/web/text-stats.mjs';
test('statistics retain raw byte counts, mixed line endings, Unicode words and grapheme characters',()=>{const raw='\ufeff你好 world\r\n👨‍👩‍👧‍👦 é\r';const result=textStats(raw);assert.deepEqual(result,{words:4,characters:9,lines:3,bytes:new TextEncoder().encode(raw).length,minutes:1});assert.deepEqual(textStats(''),{words:0,characters:0,lines:1,bytes:0,minutes:0});});

import {EditorState,EditorSelection} from '@codemirror/state';
test('selection counts words and graphemes independently and counts each touched logical line once',()=>{
 const doc='你好 Caféine 👩🏽‍💻\n多行 résumé\n最后';
 const state=EditorState.create({doc,extensions:EditorState.allowMultipleSelections.of(true),
  selection:EditorSelection.create([EditorSelection.range(0,2),EditorSelection.range(3,doc.indexOf('\n')),EditorSelection.range(doc.indexOf('résumé'),doc.length)])});
 const stats=selectionStats(state);
 assert.deepEqual(stats,{words:6,characters:18,lines:3,ranges:3});
 assert.equal(selectionWordCount(state),stats.words);
 assert.equal(wordCount('Caféine résumé 👩🏽‍💻'),2);
 assert.equal(selectionStats(EditorState.create({doc})),null);
});
test('word counts reuse immutable text without going stale across line changes, partial selections and history',()=>{
 const lines=['中文 abc_123','', '👩🏽‍💻 e\u0301clair 𠀀','hello','world'];
 const original=EditorState.create({doc:(lines.join('\n')+'\n').repeat(600)});
 let state=original;
 for(const insert of ['这里插入\n\n一行','合成词','\n','a\n字母\n','']){
  assert.equal(documentWordCount(state.doc),wordCount(state.doc.toString()));
  const a=state.doc.line(32).from,b=state.doc.line(34).to;
  state=state.update({changes:[{from:2,insert:'test'},{from:a,to:b,insert}]}).state;
  const head=state.doc.length-9;
  state=state.update({selection:{anchor:head,head:4}}).state;
  assert.equal(selectionWordCount(state),wordCount(state.sliceDoc(4,head)));
 }
 assert.equal(documentWordCount(original.doc),wordCount(original.doc.toString()));
 assert.equal(documentWordCount(EditorState.create().doc),0);
});
