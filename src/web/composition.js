import {Compartment,EditorSelection,StateEffect,StateField,Text,Transaction} from '@codemirror/state';
import {EditorView,ViewPlugin} from '@codemirror/view';
import {historyField,isolateHistory} from '@codemirror/commands';

export const setComposing = StateEffect.define();
export const compositionState = StateField.define({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setComposing)) value = effect.value;
    return value;
  }
});
export const isComposing = view => !!view && (view.compositionStarted || view.state.field(compositionState, false) === true);

// WebKit can deliver the confirming Enter after compositionend. Finish the
// pending commit before the next independent edit or cursor movement.
const pendingCommits = new WeakMap();
const cancelledHistory = new Compartment();
export function finishCommitBeforeKey(view,event) {
  if (!view || event.target !== view.contentDOM || event.isComposing ||
      event.keyCode === 229 || view.compositionStarted) return;
  if (event.metaKey || event.ctrlKey || event.key.length===1 || event.key.startsWith('Arrow') ||
      ['Home','End','Backspace','Delete','PageUp','PageDown'].includes(event.key)) pendingCommits.get(view)?.();
}

// A native composition has one marked DOM range. Writing its provisional
// spelling at other cursors can interrupt the IME, and CodeMirror must skip
// secondary ranges in the same text node. Let the first native transaction
// retain the complete pre-edit selection for undo, then edit only the primary.
const primaryComposition=EditorView.inputHandler.of((view,from,to,insert,defaultInsert)=>{
  const {state}=view;
  if(!view.compositionStarted||!state.field(compositionState)||state.selection.ranges.length===1)return false;
  const tr=defaultInsert(),main=tr.newSelection.main;
  const shift=from-tr.changes.mapPos(from,-1);
  view.dispatch({changes:{from,to,insert},selection:EditorSelection.single(main.anchor+shift,main.head+shift),
    userEvent:tr.annotation(Transaction.userEvent),scrollIntoView:true});
  return true;
});

function cancelComposition(view,before,cancelEffects){
  const {doc,selection}=before,{main}=selection,current=view.state;
  if(current.doc===doc||current.readOnly)return;
  // Native cancellation can leave the original selection deleted. Only
  // put it back when the rest of the document is demonstrably unchanged.
  if(!current.doc.eq(doc)){
    if(main.empty||current.selection.ranges.length!==1||!current.selection.main.empty||
       current.selection.main.head!==main.from||!doc.replace(main.from,main.to,Text.empty).eq(current.doc))return;
    view.dispatch({changes:{from:main.from,insert:doc.slice(main.from,main.to)}});
  }
  // Provisional typing also cleared the redo branch. Reinitialize just the
  // history field on the restored document, then release the captured value.
  const history=before.field(historyField,false);
  const effects=[cancelEffects?.(before)].filter(Boolean);
  if(history)effects.push(cancelledHistory.reconfigure(historyField.init(()=>history)));
  view.dispatch({selection,effects,annotations:Transaction.addToHistory.of(false)});
  if(history)view.dispatch({effects:cancelledHistory.reconfigure([])});
}

function completeSelection(view,before,text){
  if(view.state.readOnly||view.state.doc===before.doc)return;
  const {selection,doc}=before,{main,mainIndex,ranges}=selection;
  const delta=text.length-(main.to-main.from),current=view.state;
  // Never replay onto a new selection or an unrelated document mutation.
  if(current.selection.ranges.length!==1||current.doc.length!==doc.length+delta||
     !current.selection.main.empty||current.selection.main.head!==main.from+text.length||
     current.sliceDoc(main.from,main.from+text.length)!==text)return;
  if(ranges.length===1)return;
  const changes=[],cursors=[];
  let offset=0;
  for(const [index,{from,to}] of ranges.entries()){
    if(index!==mainIndex){
      const shift=index>mainIndex?delta:0;
      changes.push({from:from+shift,to:to+shift,insert:text});
    }
    cursors.push(EditorSelection.cursor(from+offset+text.length));
    offset+=text.length-(to-from);
  }
  view.dispatch({changes,selection:EditorSelection.create(cursors,mainIndex),userEvent:'input.type.compose'});
}

// A previous compositionend must never release a newer composition. Timers
// belong to this editor instance, so loading another document cancels them.
export function compositionGuard(onChange,cancelEffects) {
  return [compositionState,cancelledHistory.of([]),primaryComposition,ViewPlugin.fromClass(class {
    constructor(view) {
      this.generation = 0; this.timer = null; this.active = false;
      // WebKit can retarget compositionend to the newly focused table widget.
      // Widget ignoreEvent prevents CodeMirror's normal bubbling handlers from
      // seeing it. Capture the lifecycle, and forward only that editor-owned
      // end event to the editable root so both guards finish together.
      this.onStart = event => {
        if (event.target.closest?.('input,textarea,[contenteditable="false"]')) return;
        this.start(view);
      };
      this.onEnd = event => {
        if (!this.active) return;
        if (event.target !== view.contentDOM && event.target.closest?.('[contenteditable="false"]') && !event.target.closest?.('input,textarea')) {
          view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', {bubbles:true,data:event.data || ''}));
          return;
        }
        this.end(view,event.data||'');
      };
      view.contentDOM.addEventListener('compositionstart', this.onStart, true);
      view.contentDOM.addEventListener('compositionend', this.onEnd, true);
      this.view = view;
    }
    start(view) {
      if(pendingCommits.has(view))this.commit(view);
      clearTimeout(this.timer); this.generation++; this.active = true;
      pendingCommits.delete(view);
      const {selection}=view.state;
      this.before=view.state;
      view.dispatch({effects:setComposing.of(true),annotations:isolateHistory.of('before')});
      onChange(true, view);
      // CodeMirror clears multiline ranges before the first input event.
      // Limit this preparatory deletion to the primary range as well.
      const {from,to}=selection.main;
      if(!view.state.readOnly&&selection.ranges.length>1&&view.state.doc.lineAt(from).number!==view.state.doc.lineAt(to).number){
        view.dispatch({changes:{from,to},selection:{anchor:from},userEvent:'input.type.compose.start'});
      }
    }
    commit(view) {
      if(!this.before)return;
      const before=this.before;
      this.before=null;
      if(!this.text)return cancelComposition(view,before,cancelEffects);
      if(before.selection.ranges.length===1&&before.selection.main.empty)return;
      completeSelection(view,before,this.text);
    }
    end(view,text) {
      this.text=text;
      const generation = this.generation;
      clearTimeout(this.timer);
      const settle = () => {
        if (!this.active || generation !== this.generation || !view.dom.isConnected) return;
        if (view.compositionStarted) { this.timer = setTimeout(settle, 20); return; }
        clearTimeout(this.timer);
        pendingCommits.delete(view);
        this.active = false;
        this.commit(view);
        view.dispatch({effects:setComposing.of(false),annotations:isolateHistory.of('after')});
        onChange(false, view);
      };
      pendingCommits.set(view,settle);
      this.timer = setTimeout(settle, 40);
    }
    destroy() {
      clearTimeout(this.timer); this.generation++;
      pendingCommits.delete(this.view);
      this.view.contentDOM.removeEventListener('compositionstart', this.onStart, true);
      this.view.contentDOM.removeEventListener('compositionend', this.onEnd, true);
    }
  })];
}
