import test from 'node:test';import assert from 'node:assert/strict';
import {saveFeedback} from '../src/web/save-feedback.mjs';
import {moveTabOrder} from '../src/web/tab-model.mjs';
test('save feedback distinguishes writes, unsaved edits, failures and conflicts without exposing a false saved state',()=>{
 const saved={hasPath:true,dirty:false,path:'/notes/a.md',savedAt:Date.now()};
 assert.equal(saveFeedback(saved).state,'saved');assert.match(saveFeedback(saved).title,/最近保存/);
 assert.equal(saveFeedback({...saved,dirty:true}).label,'未保存');assert.equal(saveFeedback({...saved,pending:1}).label,'保存中…');
 assert.equal(saveFeedback({...saved,error:{message:'disk full'}}).label,'保存失败');assert.match(saveFeedback({...saved,error:'disk full'}).title,/⌘S/);
 assert.equal(saveFeedback({...saved,conflict:true}).state,'conflict');assert.equal(saveFeedback({...saved,conflict:true,merged:true}).label,'合并待保存');
 assert.equal(saveFeedback({hasPath:false,dirty:false}).label,'新文稿');assert.match(saveFeedback({...saved,autoSave:false}).title,/手动保存/);
});
test('save feedback identifies file permissions independently of reading mode',()=>{
 const base={hasPath:true,dirty:true,path:'/notes/a.md'};
 assert.equal(saveFeedback({...base,reading:true}).label,'阅读模式 · 未保存');
 assert.equal(saveFeedback({...base,fileWriteRestricted:true}).label,'文件不可写 · 未保存');
 const both=saveFeedback({...base,reading:true,fileWriteRestricted:true});
 assert.match(both.title,/退出阅读模式/);
 assert.match(both.title,/检查文件或所在目录的写入权限/);
 assert.equal(saveFeedback({...base,error:{message:'restricted',writeRestricted:true}}).label,'文件不可写');
 assert.equal(saveFeedback({...base,error:{message:'restored',permissionRestored:true}}).label,'可重试保存');
 assert.equal(saveFeedback({...base,reading:true,pending:1}).state,'saving');
 assert.equal(saveFeedback({...base,reading:true,conflict:true}).state,'conflict');
});
test('tab moves remain a permutation, preserve pin groups and insert before or after the target',()=>{
 const tabs=[{id:'p',pinned:true},{id:'a'},{id:'b'},{id:'c'}];
 assert.deepEqual(moveTabOrder(tabs,'a','c',true),['p','b','c','a']);assert.deepEqual(moveTabOrder(tabs,'c','a'),['p','c','a','b']);
 assert.deepEqual(moveTabOrder(tabs,'p','b'),['p','a','b','c']);assert.deepEqual(moveTabOrder(tabs,'p'),['p','a','b','c']);
 assert.deepEqual(moveTabOrder(tabs,'missing','a'),['p','a','b','c']);assert.deepEqual(moveTabOrder(tabs,'a','a'),['p','a','b','c']);
});
