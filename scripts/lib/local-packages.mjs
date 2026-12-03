import {lstat,readdir,rm} from 'node:fs/promises';
import path from 'node:path';

const appName='Mokune MD.app';
const releaseFolder=/^(?:local-package-[\w.-]+|mokune-md-[\w.-]+-build\d+-draft)$/;
const installer=/^mokune-md-\d[\w.-]*-macos-(?:universal|arm64|x86_64)(?:-[\w.-]+)?\.(?:zip|dmg|pkg)$/i;
const namedCopy=/^Mokune(?:[ -]MD)?(?:[ -]+v?\d+(?:\.\d+){1,3}(?:[ -]+(?:arm64|x86_64|universal))?)?\.(?:app|zip|dmg|pkg)$/i;

async function entries(directory){
 try{
  if(!(await lstat(directory)).isDirectory())return [];
  return await readdir(directory,{withFileTypes:true});
 }catch(error){
  if(error.code==='ENOENT')return [];
  throw error;
 }
}

export async function pruneLocalPackages(root,{keepRelease}={}){
 const dist=path.join(root,'dist'),releases=path.join(root,'.release');
 const live=path.join(dist,appName),keep=keepRelease&&path.resolve(root,keepRelease);
 if(keep&&(path.dirname(keep)!==releases||!releaseFolder.test(path.basename(keep))||!(await lstat(keep)).isDirectory())){
  throw new Error('Expected a completed local release directory.');
 }
 const marker=keep?path.join(keep,'SHA256SUMS.txt'):path.join(live,'Contents/MacOS/Mokune');
 const completion=await lstat(marker);
 if(!completion.isFile())throw new Error('The newest Mokune package is missing.');
 const removed=[];
 async function prune(directory){
  for(const entry of await entries(directory)){
   const target=path.join(directory,entry.name);
   if(target===live||!(installer.test(entry.name)||namedCopy.test(entry.name)))continue;
   if(!entry.isFile()&&!(entry.isDirectory()&&/\.app$/i.test(entry.name)))continue;
   try{
    const info=await lstat(target);
    if(info.isSymbolicLink()||info.mtimeMs>completion.mtimeMs)continue;
    await rm(target,{recursive:info.isDirectory(),force:true});
    removed.push(path.relative(root,target));
   }catch(error){
    if(error.code!=='ENOENT')throw error;
   }
  }
 }
 if(!keep)await prune(dist);
 for(const entry of await entries(releases)){
  const directory=path.join(releases,entry.name);
  if(entry.isDirectory()&&directory!==keep&&releaseFolder.test(entry.name))await prune(directory);
 }
 return removed;
}
