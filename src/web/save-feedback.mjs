export function saveFeedback({hasPath,dirty,conflict=false,merged=false,pending=0,error=null,savedAt=null,path='',autoSave=true,reading=false,fileWriteRestricted=false}){
 let state,label;
 const restricted=fileWriteRestricted||!!error?.writeRestricted;
 if(conflict){state='conflict';label=merged?'合并待保存':'发现外部更改';}
 else if(pending){state='saving';label='保存中…';}
 else if(error){state='error';label=restricted?'文件不可写':error.permissionRestored?'可重试保存':'保存失败';}
 else if(restricted){state='restricted';label=dirty?'文件不可写 · 未保存':'文件不可写';}
 else if(reading){state='reading';label=dirty?'阅读模式 · 未保存':'阅读模式';}
 else if(dirty){state='dirty';label='未保存';}
 else{state=hasPath?'saved':'new';label=hasPath?'已保存':'新文稿';}
 const details=[path||'文稿尚未保存到本地文件'];
 const accessibility=[];
 if(reading)accessibility.push('阅读模式限制编辑。退出阅读模式可继续修改，已有编辑仍可保存。');
 if(restricted)accessibility.push('请检查文件或所在目录的写入权限，或另存到其他位置。');
 details.push(...accessibility);
 if(dirty)details.push('文稿有未保存的编辑。');
 if(savedAt)details.push('最近保存：'+new Date(savedAt).toLocaleTimeString('zh-CN',{hour12:false}));
 if(error)details.push(error.message||error,'按 ⌘S 重试；恢复草稿仍会保留。');
 else if(state==='saving')details.push('正在写入文稿；写入期间的新修改会继续保留。');
 else if(!restricted)details.push(autoSave?'自动保存已开启':'手动保存 · ⌘S');
 return {state,label,title:details.join('\n'),accessibility:accessibility.join(' ')};
}
