import {inlineStyles} from './inline-style.mjs';
import {documentExtensions,extensionRanges} from './extended-markdown.mjs';
import {StateEffect,countColumn} from '@codemirror/state';
import {Decoration, ViewPlugin} from '@codemirror/view';
import {syntaxTree} from '@codemirror/language';
import {isComposing, setComposing} from './composition.js';

const refresh = StateEffect.define();
let markerAdvance;
function markerWidth(prefix,tabSize){
  if(markerAdvance==null){
    const context=document.createElement('canvas').getContext('2d');
    context.font='10px Menlo,monospace';
    markerAdvance=context.measureText('#').width;
  }
  return markerAdvance*countColumn(prefix,tabSize);
}
const inCode = (state,pos) => {
  let node=syntaxTree(state).resolveInner(pos,1);
  while(node) {if(node.name==='FencedCode'||node.name==='CodeBlock') return node;node=node.parent;}
  return false;
};

// Only reserve space for an actual list marker from the Markdown tree.
// Continuation rows line up with the text even when a task switches between
// its interactive checkbox and the editable source.
function listPrefix(state,node){
  const line=state.doc.lineAt(node.from);
  const quote=line.text.match(/^(?:[ \t]*>[ \t]?)+/)?.[0]??'';
  const indent=line.text.slice(quote.length,node.from-line.from);
  if(!/^[ \t]*$/.test(indent))return null;
  const whitespace=line.text.slice(node.to-line.from).match(/^[ \t]+/);
  if(!whitespace)return null;
  const from=line.from+quote.length,to=node.to+whitespace[0].length;
  const task=node.node.parent?.getChild('Task')?.getChild('TaskMarker');
  const end=task?.from===to?task.to+(line.text.slice(task.to-line.from).match(/^[ \t]*/)[0].length):to;
  const columns=countColumn(state.sliceDoc(from,end),state.tabSize);
  // Very deep indentation must still be editable, without forcing the
  // remaining text into a one-character column.
  if(columns>24)return null;
  return {from,to,end,columns};
}

function decorations(view) {
  const model=documentExtensions(view.state.doc),ranges=[],seen=new Set(),masked=extensionRanges(model);
  // CodeMirror keeps the ranges ordered and disjoint. Locate the first one
  // touching this line without scanning every cursor for each syntax node.
  const selected=view.state.selection.ranges;
  function firstSelection(from){
    let low=0,high=selected.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(selected[mid].to<from)low=mid+1;else high=mid;
    }
    return low;
  }
  const activeAt=(from,to)=>selected[firstSelection(from)]?.from<=to;
  const activeLine=span=>activeAt(view.state.doc.lineAt(span.from).from,view.state.doc.lineAt(span.to).to);
  const add=(from,to,cls)=>{if(to>from) ranges.push(Decoration.mark({class:cls}).range(from,to));};
  for(const {from,to} of view.visibleRanges) {
    for(let pos=view.state.doc.lineAt(from).from;pos<=to;) {
      const line=view.state.doc.lineAt(pos);
      if(seen.has(line.number)) {pos=line.to+1;continue;}
      seen.add(line.number);
      if(masked.some(r=>line.from>=r.from&&line.from<=r.to)){ranges.push(Decoration.line({class:'md-extension-source'}).range(line.from));if(line.to===view.state.doc.length)break;pos=line.to+1;continue;}
      const text=line.text;
      const active=activeAt(line.from,line.to);
      const marker=active?'md-marker-active':'md-marker';
      const code=inCode(view.state,line.from)||inCode(view.state,Math.max(line.from,line.to-1));
      const classes=[];let lineStyle='';
      if(code) {
        classes.push('md-code');
        if(line.from===view.state.doc.lineAt(code.from).from)classes.push('md-code-first');
        if(line.to===view.state.doc.lineAt(code.to).to)classes.push('md-code-last');
        const fence=code.getChildren('CodeMark').find(mark=>view.state.doc.lineAt(mark.from).number===line.number);
        if(fence) {
          classes.push('md-fence');
          add(fence.from,line.to,marker);
        } else if(active) {
          for(let i=firstSelection(line.from);i<selected.length&&selected[i].from<line.to;i++){
            const range=selected[i];
            add(Math.max(line.from,range.from),Math.min(line.to,range.to),'md-code-selection');
          }
        }
      } else {
        if(!text&&line.from>0&&line.to<view.state.doc.length&&
           view.state.doc.line(line.number-1).length&&view.state.doc.line(line.number+1).length){
          classes.push('md-paragraph-gap');
        }
        const heading=text.match(/^( {0,3}#{1,6})[ \t]+/);
        if(heading) {classes.push(`md-h${heading[1].trim().length}`,'md-heading');lineStyle=`--heading-prefix:${markerWidth(heading[0],view.state.tabSize)}px`;add(line.from,line.from+heading[0].length,marker+' md-heading-prefix');}
        const quote=text.match(/^(?:[ \t]*>[ \t]?)+/);
        if(quote) {
          classes.push('md-quote');
          if(!text.slice(quote[0].length).trim())classes.push('md-quote-gap');
          lineStyle='--quote-prefix:'+markerWidth(quote[0],view.state.tabSize)+'px';
          add(line.from,line.from+quote[0].length,marker+' md-quote-prefix');
        }
        const callout=model.callouts.find(c=>line.number>c.startLine&&line.number<=c.endLine);
        if(callout){
          classes.push('md-callout',`callout-${callout.type.toLowerCase()}`);
          if(line.number===callout.startLine+1){
            classes.push('callout-title');
            const label=text.match(/^ {0,3}>[ \t]*(\[!)(\w+)(\])/);
            if(label){const start=line.from+label[0].indexOf('[!');add(start,start+2,marker);add(start+2,start+2+label[2].length,'md-callout-label');add(start+2+label[2].length,start+3+label[2].length,marker);}
          }
          if(line.number===callout.endLine)classes.push('md-callout-last');
        }

      }
      if(active) classes.push('md-active-block');
      if(classes.length) ranges.push(Decoration.line({class:classes.join(' '),attributes:lineStyle?{style:lineStyle}:{}}).range(line.from));
      if(line.to===view.state.doc.length) break;
      pos=line.to+1;
    }
  }
  // Syntax nodes handle nested emphasis/code, multi-backtick spans, lists and
  // Setext headings without changing document text or DOM character widths.
  const tree=syntaxTree(view.state),painted=new Set();
  for(const visible of view.visibleRanges){
    for(const span of inlineStyles(tree,visible.from,visible.to)){
      if(masked.some(r=>span.from>=r.from&&span.from<=r.to))continue;
      const key=span.from+':'+span.to+':'+span.role;if(painted.has(key))continue;painted.add(key);
      const active=activeLine(span);
      if(span.role==='marker'){
        const cls=(active?'md-marker-active':'md-marker')+' md-inline-marker';
        const attributes={style:'--marker-length:'+Math.min(2,span.to-span.from)};
        ranges.push(Decoration.mark({class:cls,attributes}).range(span.from,span.to));
      }else add(span.from,span.to,'md-'+span.role);
    }
    tree.iterate({from:visible.from,to:visible.to,enter(node){
      if(masked.some(r=>node.from>=r.from&&node.from<=r.to))return false;
      if(['FencedCode','CodeBlock','Table','Image','HTMLBlock','LinkReference'].includes(node.name))return false;
      if(node.name==='ListMark'){
        const key=node.from+':list';if(painted.has(key))return;painted.add(key);
        const active=activeLine(node);
        const bullet=/^[-+*]$/.test(view.state.sliceDoc(node.from,node.to));
        const prefix=listPrefix(view.state,node);
        if(prefix){
          const start=view.state.doc.lineAt(node.from).from;
          const task=prefix.end>prefix.to;
          ranges.push(Decoration.line({class:'md-list-item'+(task?' md-list-task':''),
            attributes:{style:'--list-inset:'+(prefix.columns-(task?1:0))*.5+'em'}}).range(start));
          // A checkbox is a replacement widget. A mark spanning it is split
          // in two by CodeMirror, which would reserve the indent twice.
          if(task&&!active){
            add(prefix.from,prefix.to,'md-list-prefix md-task-prefix');
            add(prefix.to+3,prefix.end,'md-task-space');
          }else add(prefix.from,prefix.end,'md-list-prefix');
        }
        add(node.from,node.to,'md-list-marker'+(bullet&&!active?' md-list-bullet':''));
      }
      if(/^SetextHeading[12]$/.test(node.name)){
        const mark=node.node.getChild('HeaderMark');if(!mark)return;
        for(let n=view.state.doc.lineAt(node.from).number;n<view.state.doc.lineAt(mark.from).number;n++){
          const line=view.state.doc.line(n),key=line.from+':setext';if(painted.has(key))continue;painted.add(key);
          ranges.push(Decoration.line({class:'md-heading md-h'+node.name.at(-1)}).range(line.from));
        }
        const active=activeAt(node.from,node.to);
        add(mark.from,mark.to,active?'md-marker-active':'md-marker');
      }
    }});
  }
  return Decoration.set(ranges,true);
}

export const livePreview=ViewPlugin.fromClass(class {
  constructor(view) {this.decorations=decorations(view);}
  update(update) {
    if(isComposing(update.view)) {this.decorations=this.decorations.map(update.changes);return;}
    if(update.docChanged||update.selectionSet||update.viewportChanged||update.startState.tabSize!==update.state.tabSize||update.transactions.some(t=>t.effects.some(e=>e.is(refresh)||e.is(setComposing)))||syntaxTree(update.startState)!==syntaxTree(update.state)) this.decorations=decorations(update.view);
  }
}, {
  decorations:value=>value.decorations,
});
