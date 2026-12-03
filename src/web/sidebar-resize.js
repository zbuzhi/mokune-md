import {restoreEditorFocus} from './editor-focus.js';
export function createSidebarResize({settings,persist,getView,canStart,onChange=()=>{}}){
 const sidebar=document.getElementById('sidebar'),handle=document.createElement('div');handle.id='sidebar-resizer';handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-label','调整侧栏宽度');handle.title='拖动调整宽度 · 双击恢复默认 · 方向键微调';sidebar.append(handle);
 let drag=null,frame=0,pending;
 const key='sidebarWidth';
 const defaultWidth=()=>innerWidth<=1100?224:256;
 const bounds=()=>{const appearance=document.getElementById('appearance'),right=appearance&&!appearance.hidden?appearance.getBoundingClientRect().width:0;return {min:200,max:Math.max(200,Math.min(520,innerWidth<=900?Math.floor(innerWidth*.8):innerWidth-320-right))};};
 const clamp=value=>Math.max(bounds().min,Math.min(bounds().max,value));
 function paint(value){const width=clamp(value);sidebar.style.width=width+'px';handle.setAttribute('aria-valuenow',String(Math.round(width)));handle.setAttribute('aria-valuemin',String(bounds().min));handle.setAttribute('aria-valuemax',String(bounds().max));return width;}
 function apply(){if(drag)return;paint(Number(settings[key])||defaultWidth());}
 function finish(cancel=false){if(!drag)return;const state=drag;drag=null;cancelAnimationFrame(frame);frame=0;if(cancel)paint(state.width);else{const width=paint(pending??state.width);settings[state.key]=Math.round(width);persist();}document.body.classList.remove('sidebar-resizing');if(handle.hasPointerCapture(state.id))handle.releasePointerCapture(state.id);onChange(false);if(state.editorFocused)restoreEditorFocus(getView());else if(state.focus?.isConnected&&state.focus!==handle)state.focus.focus({preventScroll:true});}
 handle.addEventListener('pointerdown',event=>{if(event.button!==0||!canStart())return;event.preventDefault();const owner=getView(),width=sidebar.getBoundingClientRect().width;pending=width;drag={id:event.pointerId,x:event.clientX,width,key:key,editorFocused:!!owner?.hasFocus,focus:document.activeElement};onChange(true);handle.focus({preventScroll:true});handle.setPointerCapture(event.pointerId);document.body.classList.add('sidebar-resizing');});
 handle.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.id)return;pending=clamp(drag.width+event.clientX-drag.x);if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(drag)paint(pending);});});
 handle.addEventListener('pointerup',event=>{if(drag&&event.pointerId===drag.id)finish();});handle.addEventListener('pointercancel',()=>finish(true));handle.addEventListener('lostpointercapture',()=>finish(true));window.addEventListener('blur',()=>finish(true));
 document.addEventListener('keydown',event=>{if(drag&&event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(true);}},true);
 handle.addEventListener('keydown',event=>{if(drag||!canStart()||event.isComposing)return;let width=sidebar.getBoundingClientRect().width;if(event.key==='ArrowLeft'||event.key==='ArrowRight')width+=(event.key==='ArrowRight'?1:-1)*(event.shiftKey?32:8);else if(event.key==='Home')width=bounds().min;else if(event.key==='End')width=bounds().max;else return;event.preventDefault();settings[key]=Math.round(paint(width));persist();});
 handle.addEventListener('dblclick',()=>{if(!canStart())return;delete settings[key];persist();apply();});
 const observer=new MutationObserver(()=>apply());observer.observe(sidebar,{attributes:true,attributeFilter:['class']});const appearance=document.getElementById('appearance');if(appearance)observer.observe(appearance,{attributes:true,attributeFilter:['hidden']});window.addEventListener('resize',()=>{if(drag)finish(true);apply();});apply();return {apply};
}
