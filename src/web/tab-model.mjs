export function moveTabOrder(items,sourceID,targetID=null,after=false){
 const source=items.find(item=>item.id===sourceID),target=items.find(item=>item.id===targetID),original=items.map(item=>item.id);
 if(!source||sourceID===targetID||target&&!!target.pinned!==!!source.pinned)return original;
 const ordered=items.filter(item=>item.id!==sourceID);let index;
 if(target){index=ordered.findIndex(item=>item.id===targetID)+(after?1:0);}
 else if(source.pinned){index=ordered.findIndex(item=>!item.pinned);if(index<0)index=ordered.length;}
 else index=ordered.length;
 ordered.splice(index,0,source);return ordered.map(item=>item.id);
}
