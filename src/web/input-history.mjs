// AppKit forwards Undo to the web app. A search field must never fall back to
// the document's native edit stack when its own history is empty.
export class InputEditHistory {
 constructor(snapshot){this.reset(snapshot);}
 reset(snapshot){this.current={...snapshot};this.past=[];this.future=[];}
 record(before,after,type='',time=Date.now()){
  if(before.value===after.value){this.current={...after};return;}
  const last=this.past.at(-1),group=['insertText','deleteContentBackward','deleteContentForward'].includes(type)&&last?.type===type&&time-last.time<750&&last.after.value===before.value&&last.after.start===before.start&&last.after.end===before.end;
  if(group){last.after={...after};last.time=time;}else{this.past.push({before:{...before},after:{...after},type,time});if(this.past.length>50)this.past.shift();}
  this.current={...after};this.future=[];
 }
 move(direction){const undo=direction==='undo',from=undo?this.past:this.future,to=undo?this.future:this.past,entry=from.pop();if(!entry)return null;to.push(entry);this.current={...(undo?entry.before:entry.after)};return {...this.current};}
}
export function createInputHistory(field){
 const snapshot=()=>({value:field.value,start:field.selectionStart??0,end:field.selectionEnd??0}),model=new InputEditHistory(snapshot());let before,composing=false,settling=false,compositionBefore,timer,applying=false;
 function finish(){clearTimeout(timer);if(!settling)return;settling=false;model.record(compositionBefore||model.current,snapshot(),'insertCompositionText');compositionBefore=undefined;before=undefined;}
 field.addEventListener('beforeinput',()=>{if(!applying&&!composing&&!settling)before=snapshot();});
 field.addEventListener('input',event=>{if(applying||composing||settling)return;model.record(before||model.current,snapshot(),event.inputType);before=undefined;});
 field.addEventListener('compositionstart',()=>{finish();composing=true;compositionBefore=snapshot();});field.addEventListener('compositionend',()=>{composing=false;settling=true;timer=setTimeout(finish,0);});
 function command(name){if(!['undo','redo'].includes(name)||composing||settling)return;const next=model.move(name);if(!next)return;applying=true;try{field.value=next.value;field.setSelectionRange(next.start,next.end);field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:name==='undo'?'historyUndo':'historyRedo'}));}finally{applying=false;}}
 field.addEventListener('keydown',event=>{if((event.metaKey||event.ctrlKey)&&!event.altKey&&event.key.toLowerCase()==='z'&&!event.isComposing&&!composing&&!settling){event.preventDefault();event.stopPropagation();command(event.shiftKey?'redo':'undo');}},true);
 return {command,reset(){clearTimeout(timer);before=undefined;compositionBefore=undefined;settling=false;composing=false;model.reset(snapshot());}};
}
