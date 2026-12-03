import test from 'node:test';
import assert from 'node:assert/strict';
import {markdownLanguage} from '@codemirror/lang-markdown';
import {spellingCandidates} from '../src/web/spelling-model.mjs';
const words=(text,options)=>spellingCandidates(text,options).items.map(item=>item.word);
test('spelling candidates keep exact UTF-16 offsets, punctuation and Chinese untouched',()=>{
 const raw='\ufeff😀 中文 speling and naïve can’t.\r\n标题 Héllo';
 const result=spellingCandidates(raw);assert.deepEqual(result.items.map(item=>item.word),['speling','and','naïve','can’t','Héllo']);
 for(const item of result.items)assert.equal(raw.slice(item.from,item.to),item.word);
 assert.equal(result.items[0].from,7);assert.equal(result.truncated,false);
});
test('spelling excludes Markdown code, URL destinations, reference IDs and metadata',()=>{
 const raw='---\ntitle: metatyppo\n---\n\nprose [lable](https://host.test/wrng "ttitle") ![altword](imagee.png) `inlinee`\n\n[idtypo]: https://host.test/path "reftitlle"\n\n    indentedtypo\n\n```js\nfencedtypo()\n```\n\nendword';
 assert.deepEqual(words(raw),['prose','lable','altword','endword']);
});
test('spelling excludes inline and display mathematics, raw HTML syntax and addresses',()=>{
 const raw='hello $alppha+betta$ \n\n$$\ngammaa\n$$\n\n\\(dellta\\) <span title="atttr">wrld</span> <https://bad.example/wrongg> www.wrongg.test other@wrng.test';
 assert.deepEqual(words(raw),['hello','wrld']);
});
test('spelling does not split identifiers, paths, domains, acronyms or camelCase',()=>{
 const raw='normal camelCase XMLHttpRequest API README foo_bar foo123 ./local/wrong.md C:\\folder\\bad.txt src/editor.js wrong.example A naïve-hypen';
 assert.deepEqual(words(raw),['normal','naïve','hypen']);
});
test('visible ranges are merged, bounded and never produce clipped partial words',()=>{
 const raw='alpha bravo charlie delta echo';
 assert.deepEqual(words(raw,{ranges:[{from:6,to:19},{from:6,to:11}]}),['bravo','charlie']);
 assert.deepEqual(words(raw,{ranges:[{from:2,to:8}]}),[]);
 const limited=spellingCandidates(raw,{maxWords:2});assert.deepEqual(limited.items.map(i=>i.word),['alpha','bravo']);assert.equal(limited.truncated,true);
 const characters=spellingCandidates(raw,{maxCharacters:12});assert.deepEqual(characters.items.map(i=>i.word),['alpha','bravo']);assert.equal(characters.truncated,true);
});
test('existing trees restrict traversal to visible windows in large documents',()=>{
 const raw='a'.repeat(250000)+'\nspeling visible',from=250001,visits=[];
 const result=spellingCandidates(raw,{tree:{iterate(options){visits.push([options.from,options.to]);}},ranges:[{from,to:raw.length}]});
 assert.deepEqual(result.items.map(item=>item.word),['speling','visible']);assert.deepEqual(visits,[[from,raw.length]]);
 assert.deepEqual(spellingCandidates(raw),{items:[],truncated:true});
});
test('long code/math spans and caller-provided cached exclusions keep syntax unmarked',()=>{
 const body='wrongword '.repeat(2500),raw='$$\n'+body+'\n$$\n\nspeling',tree=markdownLanguage.parser.parse(raw),from=body.length/2|0;
 assert.deepEqual(words(raw,{tree,ranges:[{from,to:from+100}]}),[]);
 const mixed='prose '+body+' endword';assert.deepEqual(words(mixed,{ranges:[{from:0,to:mixed.length}],excluded:[{from:6,to:6+body.length}]}),['prose','endword']);
});
test('empty/invalid ranges do not scan text and unsupported input is harmless',()=>{
 assert.deepEqual(spellingCandidates(null),{items:[],truncated:false});assert.deepEqual(spellingCandidates('speling',{ranges:[]}),{items:[],truncated:false});assert.deepEqual(words('speling',{ranges:[{from:9,to:2},{from:-5,to:-1}]}),[]);
});

test('adversarial long prose and dotted identifiers stay within the visible scan budget',()=>{const tree={iterate(){}};for(const raw of ['a'.repeat(60000),'a.'.repeat(30000),'$'.repeat(60000)]){const result=spellingCandidates(raw,{tree,ranges:[{from:0,to:40000}]});assert.deepEqual(result.items,[]);}});
