import {Direction, RectangleMarker, layer} from '@codemirror/view';

// Use DOM text geometry for soft wraps, styled spans and bidirectional text.
// Keep CodeMirror's selection state, clipboard behavior and cursor layer.
export const textSelectionLayer = layer({
 above: true,
 class: 'mokune-selection-layer',
 update(update) {
  return update.selectionSet || update.docChanged || update.viewportChanged;
 },
 markers(view) {
  const selections = view.state.selection.ranges.filter(range =>
   !range.empty && range.to > view.viewport.from && range.from < view.viewport.to);
  if (!selections.length) return [];

  const scroll = view.scrollDOM;
  const box = scroll.getBoundingClientRect();
  const left = (view.textDirection === Direction.LTR ? box.left : box.right - scroll.clientWidth * view.scaleX)
   - scroll.scrollLeft * view.scaleX;
  const top = box.top - scroll.scrollTop * view.scaleY;
  const document = view.contentDOM.ownerDocument;
  const textRange = document.createRange();
  const markers = [];
  let first = 0;
  for (const line of view.contentDOM.querySelectorAll('.cm-line')) {
   if (line.closest('[contenteditable="false"]') && view.contentDOM.isContentEditable) continue;
   const from = view.posAtDOM(line, 0);
   const to = view.posAtDOM(line, line.childNodes.length);
   while (first < selections.length && selections[first].to <= from) first++;
   if (first === selections.length) break;
   if (selections[first].from >= to) continue;

   const fragments = [];
   const walker = document.createTreeWalker(line, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
     if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
     return node.getAttribute('contenteditable') === 'false' || node.matches('.md-marker, .md-code-selection')
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    }
   });
   for (let node = walker.nextNode(), index = first; node; node = walker.nextNode()) {
    const start = view.posAtDOM(node, 0);
    const end = start + node.length;
    while (index < selections.length && selections[index].to <= start) index++;
    for (let i = index; i < selections.length && selections[i].from < end; i++) {
     textRange.setStart(node, Math.max(0, selections[i].from - start));
     textRange.setEnd(node, Math.min(node.length, selections[i].to - start));
     for (const rect of textRange.getClientRects()) {
      if (rect.width > 0 && rect.height > 0) {
       fragments.push(rect);
      }
     }
    }
   }
   // Inline formatting can split a single visual band into consecutive
   // text boxes. Merge only touching boxes with the same vertical bounds.
   fragments.sort((a, b) => a.top - b.top || a.left - b.left);
   let band;
   for (const rect of fragments) {
    if (band && Math.abs(rect.top - band.top) <= .5 &&
        Math.abs(rect.bottom - band.bottom) <= .5 && rect.left <= band.right + .5 && rect.right >= band.left - .5) {
     band.left = Math.min(band.left, rect.left);
     band.right = Math.max(band.right, rect.right);
    } else {
     band = {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom};
     markers.push(band);
    }
   }
  }
  return markers.map(band => new RectangleMarker(
   'cm-selectionBackground', band.left - left, band.top - top,
   band.right - band.left, band.bottom - band.top
  ));
 }
});
