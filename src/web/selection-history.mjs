import {StateEffect,Transaction} from '@codemirror/state';
import {invertedEffects} from '@codemirror/commands';

// A replacement can't always map a selection back to its original position.
// Keep the two immutable selections in the same history event as the text.
const endpoints=StateEffect.define();
export const selectionHistory=invertedEffects.of(tr=>{
 if(!tr.docChanged)return [];
 // Grouped inverses arrive newest first. On undo/redo the whole group turns
 // into one transaction, so retain only its two outer selections.
 let first,last;
 for(const effect of tr.effects)if(effect.is(endpoints)){
  first??=effect.value;
  last=effect.value;
 }
 return [endpoints.of(first
  ?{target:first.reverse,reverse:last.target,table:first.table}
  :{target:tr.startState.selection,reverse:tr.newSelection,table:tr.isUserEvent('input.table')})];
});

export function dispatchWithSelection(transactions,view){
 const tr=transactions.at(-1);
 if(tr?.isUserEvent('undo')||tr?.isUserEvent('redo')){
  const entry=tr.effects.findLast(effect=>effect.is(endpoints))?.value;
  const selection=entry?.target;
  // A table edit leaves the text caret outside the grid. Keep the current
  // viewport anchored to the same block instead of scrolling to that caret.
  const scroll=entry?.table&&view.dom?.querySelector('.md-table-preview')?
   view.scrollSnapshot().map(tr.changes):undefined;
  // CodeMirror deliberately bypasses input filters on undo/redo. Apply the
  // exact selection in the same view update, without another undo step.
  const restore=selection&&!selection.eq(tr.newSelection,true)&&selection.ranges.at(-1).to<=tr.newDoc.length;
  if(restore||scroll){
   const correction=tr.state.update({selection:restore?selection:undefined,effects:scroll,
    scrollIntoView:!scroll,annotations:Transaction.addToHistory.of(false)});
   transactions=[...transactions,correction];
  }
 }
 view.update(transactions);
}
