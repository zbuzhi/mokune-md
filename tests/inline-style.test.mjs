import test from 'node:test';
import MarkdownIt from 'markdown-it';
import {chineseLabelSyntax,chineseLabelPlugin} from '../src/web/chinese-label-emphasis.mjs';
import assert from 'node:assert/strict';
import {markdownLanguage} from '@codemirror/lang-markdown';
import {inlineStyles} from '../src/web/inline-style.mjs';
const styles=source=>inlineStyles(markdownLanguage.parser.parse(source));
const content=(source,role)=>styles(source).filter(span=>span.role===role).map(span=>source.slice(span.from,span.to));
test('nested emphasis and code use parsed boundaries, including multiple backticks',()=>{
 const s='**加粗 `code`** 和 ***双重强调***，``含 ` 单反引号``';
 assert.deepEqual(content(s,'strong'),['加粗 `code`','双重强调']);assert.deepEqual(content(s,'emphasis'),['**双重强调**']);
 assert.deepEqual(content(s,'inline-code'),['code','含 ` 单反引号']);
});
test('escaped/unmatched delimiters stay literal and inline code masks emphasis',()=>{
 assert.deepEqual(styles('\\*字面* 和 **未闭合'),[]);
 assert.deepEqual(content('`**literal**`','strong'),[]);assert.deepEqual(content('`**literal**`','inline-code'),['**literal**']);
 assert.deepEqual(content('a_b_c foo__bar__baz','strong'),[]);
});
test('block/inline code, table/image source are never decorated as prose',()=>{
 for(const s of ['```md\n**literal**\n```','    **literal**','| A |\n| --- |\n| **cell** |','![**alt**](a.png)'])assert.deepEqual(content(s,'strong'),[]);
 assert.deepEqual(content('> - **项目 `x`**\n\n*multi\nline*','inline-code'),['x']);
 assert.deepEqual(content('> - **项目 `x`**\n\n*multi\nline*','emphasis'),['multi\nline']);
});

test('Chinese label emphasis agrees in editor and rendered Markdown',()=>{
 const standard=new MarkdownIt(),renderer=new MarkdownIt().use(chineseLabelPlugin);
 const parser=markdownLanguage.parser.configure(chineseLabelSyntax);
 for(const label of ['询价单物料： ','标准件：','物料1: ','字段：　']){
  const source='- **'+label+'**根据物料分类';
  const bold=inlineStyles(parser.parse(source)).filter(span=>span.role==='strong');
  assert.deepEqual(bold.map(span=>source.slice(span.from,span.to)),[label]);
  assert.ok(renderer.render(source).includes('<strong>'+label+'</strong>根据物料分类'));
 }
 for(const literal of ['`**字段： **正文`','\\*\\*字段： **正文','**未闭合： 正文','**说明： **重点** 后文**','**普通**文字','**a: **text','```md\n**字段： **正文\n```']){
  assert.equal(parser.parse(literal).toString(),markdownLanguage.parser.parse(literal).toString());
  assert.equal(renderer.render(literal),standard.render(literal));
 }
});
