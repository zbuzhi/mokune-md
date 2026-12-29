// Some documents put the space before the closing ** of a Chinese field label,
// or follow its colon immediately with ** and more text. Limit this extension
// to plain labels so code, links and nested emphasis keep their usual grammar.
const label = /\*\*([\p{L}\p{N}][\p{L}\p{M}\p{N}\p{Zs}]*[:：])([\p{Zs}\t]*)\*\*(?!\*)/uy;
const followingStrong = /[^\s*](?:[^*\r\n]*?[^\s*])?\*\*/y;

function labelEnd(text, start, limit) {
  if (text[start] !== '*' || text[start + 1] !== '*' || text[start - 1] === '*') return -1;
  label.lastIndex = start;
  const match = label.exec(text);
  if (!match || label.lastIndex > limit || !/\p{Script=Han}/u.test(match[1])) return -1;
  const end = label.lastIndex;
  // Leave ordinary CommonMark delimiters to the standard emphasis rule.
  if (!match[2] && !/^[\p{L}\p{M}\p{N}]/u.test(text.slice(end, end + 2))) return -1;
  // In **说明： **重点** 后文** the middle pair opens normal nested emphasis.
  followingStrong.lastIndex = end;
  if (followingStrong.test(text) && followingStrong.lastIndex <= limit) return -1;
  return end;
}

export const chineseLabelSyntax = {parseInline: [{
  name: 'ChineseLabelStrong',
  before: 'Emphasis',
  parse(cx, ch, pos) {
    if (ch !== 42) return -1;
    const end = labelEnd(cx.text, pos - cx.offset, cx.text.length);
    if (end < 0) return -1;
    const to = cx.offset + end;
    return cx.addElement(cx.elt('StrongEmphasis', pos, to, [
      cx.elt('EmphasisMark', pos, pos + 2), cx.elt('EmphasisMark', to - 2, to)
    ]));
  }
}]};

export function chineseLabelPlugin(md) {
  md.inline.ruler.before('emphasis', 'chinese_label_strong', (state, silent) => {
    const end = labelEnd(state.src, state.pos, state.posMax);
    if (end < 0) return false;
    if (!silent) {
      state.push('strong_open', 'strong', 1).markup = '**';
      state.push('text', '', 0).content = state.src.slice(state.pos + 2, end - 2);
      state.push('strong_close', 'strong', -1).markup = '**';
    }
    state.pos = end;
    return true;
  });
}
