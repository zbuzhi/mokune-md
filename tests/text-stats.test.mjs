import test from 'node:test';import assert from 'node:assert/strict';import {textStats,wordCount,selectionWordCount,selectionStats} from '../src/web/text-stats.mjs';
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
