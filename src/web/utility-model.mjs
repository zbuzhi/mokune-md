export function quickOpenPaths(files){
 const groups=new Map(),labels=new Map();
 for(const file of files){
  const key=file.name.normalize('NFC').toLocaleLowerCase();
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(file);
 }
 for(const group of groups.values()){
  if(group.length<2)continue;
  const paths=group.map(({path})=>{
   const parts=path.split('/').slice(0,-1).reverse();
   return {path,parts,key:parts.join('\0')};
  }).sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
  const shared=(a,b)=>{
   if(!b)return 0;
   let count=0;
   while(count<a.length&&a[count]===b[count])count++;
   return count;
  };
  for(const [i,{path,parts}] of paths.entries()){
   const count=Math.max(shared(parts,paths[i-1]?.parts),shared(parts,paths[i+1]?.parts))+1;
   const directory=parts.slice(0,count).reverse().join('/');
   labels.set(path,directory?(count<parts.length?'…/':'')+directory:'工作区根目录');
  }
 }
 return labels;
}

export function createFileSearch(files){
 const compare=new Intl.Collator().compare;
 const indexed=files.map(file=>({
  file,name:file.name.normalize('NFC').toLocaleLowerCase(),
  path:file.path.normalize('NFC').toLocaleLowerCase()
 })).sort((a,b)=>compare(a.file.path,b.file.path));
 const all=indexed.map(entry=>entry.file);
 return query=>{
  const needle=query.trim().normalize('NFC').toLocaleLowerCase();
  if(!needle)return all;
  const terms=needle.split(/\s+/);
  const matches=[];
  for(const {file,name,path} of indexed){
   let score;
   if(name===needle)score=1000;
   else if(path===needle)score=950;
   else if(name.startsWith(needle))score=800;
   else if(name.includes(needle))score=600-name.indexOf(needle);
   else if(path.includes(needle))score=400-path.indexOf(needle);
   else if(terms.length>1){
    if(!terms.every(term=>path.includes(term)||name.includes(term)))continue;
    score=300+terms.filter(term=>name.includes(term)).length;
   }else {
    let index=0,gaps=0,last=-1;
    for(let i=0;i<path.length&&index<needle.length;i++)if(path[i]===needle[index]){
     gaps+=last<0?0:i-last-1;
     last=i;
     index++;
    }
    if(index<needle.length)continue;
    score=100-gaps;
   }
   matches.push({file,score});
  }
  return matches.sort((a,b)=>b.score-a.score).map(entry=>entry.file);
 };
}
export function parseLocation(query,lineLengths){
 const match=query.trim().match(/^(\d+)(?::(\d+))?$/);if(!match)return null;
 const requested=Number(match[1]),column=Number(match[2]||1);if(!Number.isSafeInteger(requested)||!Number.isSafeInteger(column)||requested<1||column<1)return null;
 const line=Math.min(requested,lineLengths.length),length=lineLengths.at(line-1)??0;return {line,column:Math.min(column,length+1)};
}
