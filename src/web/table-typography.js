// Identifiers can wrap at underscores without putting spaces or invisible
// characters in the clipboard, the Markdown source or the PDF text.
export function formatTable(table){
  const columns=table.rows[0]?.cells.length;
  if(columns)table.style.setProperty('--column-count',columns);
  for(const code of table.querySelectorAll('td code,th code')){
    const text=code.textContent;
    if(code.childElementCount||text.length>256||!text.includes('_'))continue;
    const parts=text.split(/_(?=[a-zA-Z0-9])/);
    if(parts.length>1)code.replaceChildren(...parts.flatMap((part,i)=>i?['_',document.createElement('wbr'),part]:[part]));
  }
}
