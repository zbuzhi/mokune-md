import {test} from 'node:test';import assert from 'node:assert/strict';import {createFileSearch} from '../src/web/utility-model.mjs';
test('quick open prioritizes file names, supports Chinese paths and fuzzy matches',()=>{const files=[{name:'说明.md',path:'docs/说明.md'},{name:'readme.md',path:'readme.md'},{name:'other.md',path:'readme/other.md'}];const find=createFileSearch(files);assert.equal(find('readme')[0].name,'readme.md');assert.equal(find('说明')[0].path,'docs/说明.md');assert.equal(find('rdm')[0].name,'readme.md');assert.equal(find('不存在').length,0);assert.equal(find('').length,3);});

import {parseLocation,quickOpenPaths} from '../src/web/utility-model.mjs';
test('goto validates positive UTF-16 line/column positions and clamps boundaries',()=>{assert.deepEqual(parseLocation('2:3',[10,5]),{line:2,column:3});assert.deepEqual(parseLocation('99:99',[10,5]),{line:2,column:6});for(const bad of ['0','2:0','-1','a','1:2:3','999999999999999999999'])assert.equal(parseLocation(bad,[2]),null);});

test('quick open keeps all ranked matches and matches canonical Unicode equivalents',()=>{const files=Array.from({length:150},(_,i)=>({name:`café ${i}.md`,path:`docs/café ${i}.md`}));const find=createFileSearch(files);assert.equal(find('cafe\u0301').length,150);assert.equal(find('café 149.md')[0],files[149]);});

test('quick-open ranks exact paths and matches tokens across directory and file names',()=>{
 const files=[{name:'intro.md',path:'archive/docs/intro.md'},{name:'intro.md',path:'docs/intro.md'},{name:'intro.md',path:'projects/intro.md'}];
 const find=createFileSearch(files);
 assert.equal(find('docs/intro.md')[0],files[1]);
 assert.deepEqual(find('projects intro'),[files[2]]);
 assert.deepEqual(find('projects missing'),[]);
});

test('same-name files show the shortest distinguishable directory suffix',()=>{
 const paths=['笔记.md','共同路径/甲 项目/archive/笔记.md','共同路径/乙 项目/archive/笔记.md','archive/笔记.md','另一个/不同名.md'];
 const labels=quickOpenPaths(paths.map(path=>({path,name:path.split('/').at(-1)})));
 assert.deepEqual(paths.map(path=>labels.get(path)),['工作区根目录','…/甲 项目/archive','…/乙 项目/archive','archive',undefined]);
 const distinct=quickOpenPaths([{name:'café.md',path:'一/café.md'},{name:'cafe\u0301.md',path:'二/cafe\u0301.md'}]);
 assert.deepEqual([...distinct.values()].sort(),['一','二']);
});
