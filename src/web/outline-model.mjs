import {extendedModel,extensionRanges} from './extended-markdown.mjs';
import {markdownLanguage} from '@codemirror/lang-markdown';
import {mathSpans} from './math-model.mjs';
export function collectHeadings(text) {
  const tree=markdownLanguage.parser.parse(text),headings=[],excluded=extensionRanges(extendedModel(text));
  tree.iterate({enter(node){if(['FencedCode','CodeBlock','HTMLBlock'].includes(node.name)){excluded.push({from:node.from,to:node.to});return false;}}});
  const blocked=[...excluded,...mathSpans(text,excluded).filter(span=>span.display)];
  tree.iterate({enter(node){
    if(['FencedCode','CodeBlock','HTMLBlock'].includes(node.name))return false;
    const match=node.name.match(/^(?:ATX|Setext)Heading([1-6])$/);if(!match)return;
    if(blocked.some(span=>span.from<=node.from&&span.to>node.from))return false;
    const raw=text.slice(node.from,node.to),title=(node.name.startsWith('Setext')?raw.replace(/\n[ \t]*(?:=+|-+)[ \t]*$/,''):raw.replace(/^#{1,6}[ \t]+/,'').replace(/[ \t]+#+[ \t]*$/,''))
      .replace(/!?(?:\[([^\]]*)\])\([^)]*\)/g,'$1').replace(/[*_`~]/g,'').replace(/\\([\\`*{}[\]()#+\-.!_|>])/g,'$1').replace(/\s+/g,' ').trim();
    if(title)headings.push({title,level:Number(match[1]),from:node.from,to:node.to});return false;
  }});
  return headings;
}
export function headingAt(headings,position) {
  let low=0,high=headings.length;
  while(low<high){const mid=(low+high)>>1;if(headings[mid].from<=position)low=mid+1;else high=mid;}
  return Math.max(0,low-1);
}


// Plain changes within an existing line cannot change block syntax. A heading
// itself (including the text of a Setext heading) always goes through the parser.
export function mapBodyEdit(headings,doc,changes){
  let safe=true;
  const plain=/^[\p{L}\p{N}\p{M} ]*$/u;
  changes.iterChanges((from,to,_start,_end,inserted)=>{
    if(!safe)return;
    const line=doc.lineAt(from);
    if(!plain.test(line.text)||!line.text.slice(0,from-line.from).trim()||!line.text.slice(to-line.from).trim()||!plain.test(inserted.toString())){safe=false;return;}
    if(!headings.length)return;
    const heading=headings[headingAt(headings,from)];
    if(heading.from<=to&&heading.to>=from)safe=false;
  });
  if(!safe)return null;
  return headings.map(heading=>({...heading,from:changes.mapPos(heading.from),to:changes.mapPos(heading.to)}));
}
