// Creates local review artifacts only; never publishes a Release or edits the feed.
import {readFile,writeFile,mkdir,mkdtemp,symlink,copyFile,rm,rename} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {createPublicKey,verify} from 'node:crypto';
import {binaryEvidence} from './lib/binary-evidence.mjs';
import {bundleFiles} from './lib/bundle-files.mjs';
import {digest} from './lib/dependency-inventory.mjs';
import {pruneLocalPackages} from './lib/local-packages.mjs';
const at=process.argv.indexOf('--app');if(at<0||!process.argv[at+1])throw Error('Expected --app PATH');
const app=path.resolve(process.argv[at+1]),pkg=JSON.parse(await readFile('package.json','utf8')),build=JSON.parse(await readFile('app.build.json','utf8')),updates=JSON.parse(await readFile('update.config.json','utf8')),sparkle=JSON.parse(await readFile('legal/sparkle.json','utf8'));
const evidence=binaryEvidence(app);
if(!evidence.signatureVerified||evidence.version!==pkg.version||evidence.build!==String(build.build)||evidence.bundleIdentifier!==build.bundleIdentifier)throw Error('Application signature or metadata differs from source');
for(const arch of ['arm64','x86_64'])execFileSync('lipo',[path.join(app,'Contents/MacOS/Mokune'),'-verify_arch',arch]);
for(const [key,value]of [['SUFeedURL',updates.feedURL],['SUPublicEDKey',updates.publicKey]])if(execFileSync('/usr/libexec/PlistBuddy',['-c',`Print :${key}`,path.join(app,'Contents/Info.plist')],{encoding:'utf8'}).trim()!==value)throw Error('App update configuration differs from source');
const official=evidence.developerID&&evidence.hardenedRuntime&&evidence.stapledTicketValidated;
await mkdir('.release',{recursive:true});
const destination=await mkdtemp(`.release/.local-package-${pkg.version}-`);
const finalDestination=path.join('.release',path.basename(destination).slice(1));
const payload=path.join(destination,'image-root');
try{
 await mkdir(payload);
 const copy=path.join(payload,'Mokune MD.app');execFileSync('ditto',[app,copy]);
 if(JSON.stringify(await bundleFiles(app))!==JSON.stringify(await bundleFiles(copy)))throw Error('Packaging changed application contents or framework symlinks');
 await symlink('/Applications',path.join(payload,'Applications'));
 await writeFile(path.join(payload,'安装说明.txt'),`Mokune MD ${pkg.version}\n\n将 Mokune MD.app 拖到 Applications 文件夹。\n${official?'':'\n这是未公证的本地预览包，没有 Apple Developer ID 签名或公证。macOS 可能阻止首次打开。请勿把本包描述为已公证发行版。\n'}\n反馈：https://github.com/zbuzhi/mokune-md/issues\n`);
 const base=`mokune-md-${pkg.version}-macos-universal${official?'':'-UNNOTARIZED-PREVIEW'}`,zip=path.join(destination,base+'.zip'),dmg=path.join(destination,base+'.dmg');
 execFileSync('ditto',['-c','-k','--sequesterRsrc','--keepParent',copy,zip]);
 execFileSync('hdiutil',['create','-quiet','-volname','Mokune MD','-srcfolder',payload,'-format','UDZO','-fs','HFS+',dmg],{stdio:'inherit'});
 execFileSync('hdiutil',['verify',dmg],{stdio:'inherit'});
 const tools=`.build/sparkle-${sparkle.version}/bin`,signature=execFileSync(`${tools}/sign_update`,['--account',updates.keychainAccount,'-p',zip],{encoding:'utf8'}).trim();
 const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(updates.publicKey,'base64')]),format:'der',type:'spki'});
 if(!verify(null,await readFile(zip),key,Buffer.from(signature,'base64')))throw Error('Update ZIP signature does not verify with the application key');
 await writeFile(path.join(destination,'update-signature.json'),JSON.stringify({file:path.basename(zip),edSignature:signature,length:(await readFile(zip)).length,publicKey:updates.publicKey,advertisedInFeed:false},null,2)+'\n');
 const notices=path.join(destination,'third-party-materials');await mkdir(notices);
 for(const file of ['LICENSE','NOTICE','THIRD_PARTY_NOTICES.md','SOURCE_AVAILABILITY.md'])await copyFile(file,path.join(notices,file));
 await copyFile('legal/sbom.cdx.json',path.join(notices,'sbom.cdx.json'));
 // Portable source and notice archives don't need AppleDouble metadata.
 const zipMaterials=(folder,archive)=>execFileSync('ditto',['-c','-k','--norsrc','--noextattr','--noqtn','--keepParent',folder,archive]);
 const noticeZip=path.join(destination,`mokune-md-${pkg.version}-third-party-materials.zip`);zipMaterials(notices,noticeZip);
 const java=JSON.parse(await readFile('legal/elk-java-components.json','utf8')),elk=JSON.parse(await readFile('legal/elk-source.json','utf8')),sourceRoot='.build/license-evidence/elk-java';
 for(const file of [...java.sourceArtifacts,...java.components,{file:elk.archiveFile,sha256:elk.archiveSHA256}])if(digest(await readFile(path.join(sourceRoot,file.file)))!==file.sha256)throw Error(`Source materials missing or changed: ${file.file}`);
 const sourceZip=path.join(destination,`mokune-md-${pkg.version}-third-party-sources.zip`);zipMaterials(sourceRoot,sourceZip);
 const manifest={version:pkg.version,build:build.build,architecture:'universal',sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),published:false,officialSigning:official,binaryEvidence:evidence,legalReview:JSON.parse(await readFile('output/license-audit.json','utf8')),artifacts:[zip,dmg,noticeZip,sourceZip].map(p=>path.basename(p))};
 await writeFile(path.join(destination,'package-report.json'),JSON.stringify(manifest,null,2)+'\n');
 const files=[zip,dmg,noticeZip,sourceZip];await writeFile(path.join(destination,'SHA256SUMS.txt'),(await Promise.all(files.map(async p=>`${digest(await readFile(p))}  ${path.basename(p)}`))).join('\n')+'\n');
 await writeFile(path.join(destination,'NOT-PUBLISHED.txt'),'Local candidate only. No release, tag or update-feed change was made. Public distribution still requires the unresolved release reviews.\n');
 await rm(payload,{recursive:true,force:true});
 await rename(destination,finalDestination);
 for(const item of await pruneLocalPackages(process.cwd(),{keepRelease:finalDestination}))console.error(`Removed old Mokune package: ${item}`);
 console.log(JSON.stringify({destination:finalDestination,officialSigning:official,signatureVerified:true,published:false,files:manifest.artifacts},null,2));
}catch(error){
 await rm(destination,{recursive:true,force:true});
 throw error;
}
