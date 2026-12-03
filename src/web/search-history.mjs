const KEY='mokune.workspace-search-history.v1',MAX_ROOTS=12,MAX_ITEMS=20,MAX_PINNED=8;
const isPinned=item=>item.pinned===true;
function trimItems(items){
 return [...items.filter(isPinned).slice(0,MAX_PINNED),...items.filter(item=>!isPinned(item)).slice(0,MAX_ITEMS)];
}
export function searchHistoryOptions(value){
 if(!value||typeof value.query!=='string'||!value.query.length)return null;
 const text=(key,max)=>typeof value[key]==='string'?value[key].slice(0,max):'';
 return {query:text('query',200),caseSensitive:value.caseSensitive===true,wholeWord:value.wholeWord===true,regularExpression:value.regularExpression===true,pathFilter:text('pathFilter',500),include:text('include',2000),exclude:text('exclude',2000)};
}
export function createSearchHistory(storage){
 if(!storage)try{storage=globalThis.localStorage;}catch{}
 let data=Object.create(null);
 try{const raw=storage?.getItem(KEY);if(raw&&raw.length<=512000){const parsed=JSON.parse(raw);if(parsed?.version===1&&Array.isArray(parsed.workspaces))for(const root of parsed.workspaces.slice(0,MAX_ROOTS)){
  if(typeof root.id!=='string'||!root.id.length||root.id.length>128||!Array.isArray(root.items))continue;
  const seen=new Set(),items=[];for(const item of root.items.slice(0,MAX_ITEMS+MAX_PINNED)){const options=searchHistoryOptions(item?.options);if(!options)continue;const id=JSON.stringify(options);if(seen.has(id))continue;seen.add(id);items.push({id,options,date:Number.isFinite(item.date)?item.date:0,...(item.pinned===true?{pinned:true}:{})});}data[root.id]={items:trimItems(items),date:Number.isFinite(root.date)?root.date:0};
 }}}catch{}
 function save(){const workspaces=Object.entries(data).map(([id,root])=>({id,...root})).sort((a,b)=>Number(b.items.some(isPinned))-Number(a.items.some(isPinned))||b.date-a.date).slice(0,MAX_ROOTS);let encoded=JSON.stringify({version:1,workspaces});while(encoded.length>512000&&workspaces.length>1){workspaces.pop();encoded=JSON.stringify({version:1,workspaces});}data=Object.assign(Object.create(null),Object.fromEntries(workspaces.map(({id,...root})=>[id,root])));try{storage?.setItem(KEY,encoded);}catch{}}
 return {
  list(root){return (data[root]?.items||[]).map(item=>({...item,options:{...item.options}}));},
  record(root,value){const options=searchHistoryOptions(value);if(!root||typeof root!=='string'||root.length>128||!options)return;const id=JSON.stringify(options),date=Date.now(),items=data[root]?.items||[];data[root]={date,items:trimItems([{id,options,date,...(items.some(item=>item.id===id&&isPinned(item))?{pinned:true}:{})},...items.filter(item=>item.id!==id)])};save();},
  togglePin(root,id){
   const entry=data[root],item=entry?.items.find(item=>item.id===id);
   if(!item||(!isPinned(item)&&entry.items.filter(isPinned).length>=MAX_PINNED))return false;
   if(isPinned(item))delete item.pinned;else item.pinned=true;
   entry.date=Date.now();entry.items=trimItems([item,...entry.items.filter(other=>other!==item)]);save();return true;
  },
  remove(root,id){if(data[root]){data[root].items=data[root].items.filter(item=>item.id!==id);save();}},
  clear(root){delete data[root];save();}
 };
}
