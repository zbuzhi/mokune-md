import test from 'node:test';
import assert from 'node:assert/strict';
import {createSearchHistory,searchHistoryOptions} from '../src/web/search-history.mjs';
const storage=()=>{const data=new Map();return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),data};};
test('history restores all options, deduplicates and moves the latest search first',()=>{const s=storage(),h=createSearchHistory(s),options={query:'中文 (test)',caseSensitive:true,wholeWord:true,regularExpression:true,pathFilter:'docs/',include:'**/*.md',exclude:'archive/'};h.record('root',options);h.record('root',{query:'other'});h.record('root',options);assert.equal(h.list('root').length,2);assert.deepEqual(h.list('root')[0].options,options);assert.deepEqual(createSearchHistory(s).list('root')[0].options,options);const copy=h.list('root');copy[0].options.query='bad';assert.equal(h.list('root')[0].options.query,options.query);});
test('history stays isolated by workspace, has bounds and supports removal/clear',()=>{const s=storage(),h=createSearchHistory(s);for(let n=0;n<25;n++)h.record('a',{query:String(n)});h.record('b',{query:'b'});assert.equal(h.list('a').length,20);const entry=h.list('a')[0];h.remove('a',entry.id);assert.equal(h.list('a').length,19);h.clear('a');assert.equal(h.list('a').length,0);assert.equal(h.list('b').length,1);for(let n=0;n<20;n++)h.record('root-'+n,{query:'hello'});assert.ok(JSON.parse([...s.data.values()][0]).workspaces.length<=12);});
test('history tolerates corrupt or unavailable storage and sanitizes external values',()=>{const s=storage();s.setItem('mokune.workspace-search-history.v1','{bad');const h=createSearchHistory(s);assert.deepEqual(h.list('a'),[]);h.record('a',{query:'x'.repeat(500),include:'*'.repeat(3000),caseSensitive:'true',raw:'private draft',replacement:'secret'});const o=h.list('a')[0].options;assert.equal(o.query.length,200);assert.equal(o.include.length,2000);assert.equal(o.caseSensitive,false);assert.equal(o.raw,undefined);assert.equal(o.replacement,undefined);assert.equal(searchHistoryOptions({query:''}),null);const denied=createSearchHistory({getItem(){throw Error();},setItem(){throw Error();}});assert.doesNotThrow(()=>denied.record('a',{query:'safe'}));assert.equal(denied.list('a').length,1);});
test('history deserialization validates version, roots, fields and duplicate records',()=>{const s=storage(),key='mokune.workspace-search-history.v1';s.setItem(key,JSON.stringify({version:1,workspaces:[{id:'a',items:[{options:{query:'x'}},{options:{query:'x'}},{options:null},{options:{query:4}}]},{id:4,items:[]}]}));assert.equal(createSearchHistory(s).list('a').length,1);s.setItem(key,JSON.stringify({version:9,workspaces:[]}));assert.deepEqual(createSearchHistory(s).list('a'),[]);});

test('maximum length rules remain readable within the global storage bound',()=>{const s=storage(),h=createSearchHistory(s);for(let root=0;root<12;root++)for(let n=0;n<20;n++)h.record('root-'+root,{query:'query-'+n,include:'中'.repeat(2000),exclude:'文'.repeat(2000),pathFilter:'x'.repeat(500)});const encoded=[...s.data.values()][0];assert.ok(encoded.length<=512000);assert.ok(createSearchHistory(s).list('root-11').length>0);});

test('pinned searches survive recent-query eviction, reload and repeated searches',()=>{
 const s=storage(),root='pinned-root',h=createSearchHistory(s),query={query:'常用关键词',include:'docs/**',regularExpression:true};
 h.record(root,query);
 const {id}=h.list(root)[0];
 assert.equal(h.togglePin(root,id),true);
 for(let n=0;n<25;n++)h.record(root,{query:`recent-${n}`});
 for(let n=0;n<15;n++)h.record(`other-${n}`,{query:'elsewhere'});
 const restored=createSearchHistory(s);
 assert.equal(restored.list(root).length,21);
 assert.deepEqual(restored.list(root)[0].options,searchHistoryOptions(query));
 restored.record(root,query);
 assert.equal(restored.list(root)[0].pinned,true);
 assert.equal(restored.togglePin(root,id),true);
 assert.equal(restored.list(root).length,20);
 restored.remove(root,id);
 assert.equal(createSearchHistory(s).list(root).some(item=>item.id===id),false);
});

test('pin limit preserves existing pins and clearing still clears the whole workspace',()=>{
 const h=createSearchHistory(storage());
 for(let n=0;n<9;n++){
  h.record('root',{query:String(n)});
  const item=h.list('root').find(item=>item.options.query===String(n));
  assert.equal(h.togglePin('root',item.id),n<8);
 }
 assert.equal(h.list('root').filter(item=>item.pinned).length,8);
 h.clear('root');
 assert.deepEqual(h.list('root'),[]);
});
