export function setupStatusDetails(){
 const details=document.getElementById('status-details');
 const toggle=document.getElementById('status-details-toggle');
 const bar=details.closest('.statusbar');

 function show(open,restoreFocus=false){
  toggle.setAttribute('aria-expanded',String(open));
  details.hidden=!open;
  if(restoreFocus)toggle.focus({preventScroll:true});
 }
 function resize(width){
  const compact=width<720;
  if(bar.dataset.compact===String(compact))return;
  const inDetails=details.contains(document.activeElement);
  const onToggle=document.activeElement===toggle;
  bar.dataset.compact=String(compact);
  toggle.hidden=!compact;
  if(compact)show(inDetails);
  else{
   details.hidden=false;
   toggle.setAttribute('aria-expanded','false');
   if(onToggle)details.querySelector('#word-count').focus({preventScroll:true});
  }
 }
 toggle.onclick=()=>show(details.hidden);
 bar.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.isComposing||bar.dataset.compact!=='true'||details.hidden)return;
  event.preventDefault();
  event.stopPropagation();
  show(false,true);
 });
 document.addEventListener('pointerdown',event=>{
  if(bar.dataset.compact==='true'&&!details.hidden&&!details.contains(event.target)&&!toggle.contains(event.target))show(false);
 });
 document.addEventListener('focusin',event=>{
  if(bar.dataset.compact==='true'&&!details.hidden&&!details.contains(event.target)&&event.target!==toggle)show(false);
 });
 resize(bar.clientWidth);
 new ResizeObserver(()=>resize(bar.clientWidth)).observe(bar);
}
