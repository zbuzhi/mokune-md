// Zoom into the part of the page the reader chose. Keep page coordinates
// independent of the image resolution and of the surrounding settings pane.
export function createPDFViewport(canvas,image,button){
 let drag=null,suppressClick=false;
 const enlarged=()=>canvas.classList.contains('enlarged');
 function point(event){
  const viewport=canvas.getBoundingClientRect(),rect=image.getBoundingClientRect();
  const x=event?event.clientX:viewport.left+canvas.clientWidth/2;
  const y=event?event.clientY:viewport.top+canvas.clientHeight/2;
  return {x:(x-rect.left)/rect.width,y:(y-rect.top)/rect.height};
 }
 function center(at){
  const viewport=canvas.getBoundingClientRect(),rect=image.getBoundingClientRect();
  canvas.scrollLeft+=rect.left+rect.width*at.x-viewport.left-canvas.clientWidth/2;
  canvas.scrollTop+=rect.top+rect.height*at.y-viewport.top-canvas.clientHeight/2;
 }
 function release(){
  if(drag&&image.hasPointerCapture(drag.id))image.releasePointerCapture(drag.id);
  drag=null;canvas.classList.remove('panning');
 }
 function setZoom(large,event){
  release();
  const at=large?point(event):null;
  canvas.classList.toggle('enlarged',large);
  button.setAttribute('aria-pressed',String(large));
  button.textContent=large?'整页':'放大';
  image.title=large?'拖动查看，点按返回整页':'点按放大此处';
  if(at)center(at);
  else canvas.scrollTo(0,0);
 }
 function toggle(event){
  if(!button.disabled&&!image.hidden)setZoom(!enlarged(),event);
 }
 image.onpointerdown=event=>{
  suppressClick=false;
  if(!enlarged()||event.button!==0||!event.isPrimary||event.pointerType==='touch')return;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:canvas.scrollLeft,top:canvas.scrollTop};
  image.setPointerCapture(event.pointerId);
  canvas.focus({preventScroll:true});
 };
 image.onpointermove=event=>{
  if(drag?.id!==event.pointerId)return;
  const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
  if(!suppressClick&&Math.hypot(dx,dy)<4)return;
  suppressClick=true;canvas.classList.add('panning');
  canvas.scrollTo(drag.left-dx,drag.top-dy);
 };
 image.onpointerup=image.onpointercancel=image.onlostpointercapture=event=>{
  if(event.pointerId===drag?.id)release();
 };
 image.onclick=event=>{
  if(!suppressClick)toggle(event.detail?event:null);
  suppressClick=false;
 };
 button.onclick=()=>toggle();
 return {toggle,reset:()=>setZoom(false),release,
  preserveCenter(change){
   const at=enlarged()&&!image.hidden?point():null;
   change();
   if(at)center(at);
  }
 };
}
