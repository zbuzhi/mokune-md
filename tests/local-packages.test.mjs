import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,symlink,rm,utimes} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pruneLocalPackages} from '../scripts/lib/local-packages.mjs';

const old=new Date('2025-01-01T00:00:00Z');
const current=new Date('2025-02-01T00:00:00Z');
const recent=new Date('2025-03-01T00:00:00Z');
const live='dist/Mokune MD.app/Contents/MacOS/Mokune';
const local='.release/local-package-0.1.0-Old001';
const installer='mokune-md-0.1.0-macos-universal-UNNOTARIZED-PREVIEW.zip';

async function workspace(t){
 const root=await mkdtemp(path.join(os.tmpdir(),'mokune-packages-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 async function write(file,time=old){
  const target=path.join(root,file);
  await mkdir(path.dirname(target),{recursive:true});
  await writeFile(target,'fixture');
  await utimes(target,time,time);
  return target;
 }
 return {root,write};
}

test('local build prunes only older installer outputs and retains the current app, source and evidence',async t=>{
 const {root,write}=await workspace(t);
 await write(live,current);
 const oldApp=await write('dist/Mokune MD 0.1.0.app/Contents/Info.plist');
 await utimes(path.dirname(path.dirname(oldApp)),old,old);
 await write(local+'/'+installer);
 await write(local+'/mokune-md-0.1.0-third-party-materials.zip');
 await write('.release/mokune-md-0.1.0-build30-draft/mokune-md-0.1.0-source-draft.zip');
 await write('dist/Mokune MD 0.1.1.dmg',recent);
 await write('dist/Independent.app/Contents/Info.plist');
 const outside=await write('outside.bin');
 await symlink(outside,path.join(root,'dist/Mokune MD 0.0.8.dmg'));
 assert.deepEqual((await pruneLocalPackages(root)).sort(),[local+'/'+installer,'dist/Mokune MD 0.1.0.app'].sort());
 assert.deepEqual(await pruneLocalPackages(root),[]);
});

test('release cleanup retains its installer set and the build app',async t=>{
 const {root,write}=await workspace(t),keep='.release/local-package-0.1.0-New001';
 await write(live,old);
 await write(local+'/'+installer);
 await write(keep+'/'+installer);
 await write(keep+'/SHA256SUMS.txt',current);
 assert.deepEqual(await pruneLocalPackages(root,{keepRelease:keep}),[local+'/'+installer]);
});

test('cleanup requires a completed replacement before removing an old installer',async t=>{
 const {root,write}=await workspace(t);
 await write(local+'/'+installer);
 await assert.rejects(pruneLocalPackages(root),{code:'ENOENT'});
 await write(live,current);
 assert.deepEqual(await pruneLocalPackages(root),[local+'/'+installer]);
});
