const definitions=[
 ['quickOpen','快速打开文稿','文稿','⌘⌃O','按文件名或路径查找文稿','快速查找文件 quick open file kuaisudakai ksdk',8],
 ['open','打开本地文稿','文稿','⌘O','打开 Markdown 或文本文件','打开文件 open document dakai dk',9],
 ['new','新建文稿','文稿','⌘N','开始一篇新文稿','新建文件 new document xinjian xj',8],
 ['openFolder','打开文件夹','文稿','⌘⇧O','浏览目录并搜索整个文档库','工作区 目录 workspace folder dakaiwenjianjia',6],
 ['save','保存文稿','文稿','⌘S','保存当前修改','存盘 save baocun bc',7],
 ['saveAs','另存为','文稿','⌘⇧S','另存当前文稿的副本','副本 备份 save as copy lingcunwei',3],
 ['reveal','在 Finder 中显示当前文稿','文稿','','查看文稿所在位置','文件位置 reveal finder path',0],
 ['resources','图片与附件管理','资源','','查看资源引用、定位和清理','资源 图片管理 附件管理 清理 resource assets cleanup',0],
 ['attachment','插入附件','资源','','复制本地附件并插入链接','添加文件 attachment insert fujian',0],
 ['find','查找与替换','查找','⌘F','查找或替换当前文稿中的文字','文内搜索 当前文稿搜索 find replace search chazhao cz',10],
 ['workspaceSearch','全局查找 · 在文件夹中搜索','查找','⌘⇧F','搜索文档库，支持正则和范围规则','全局搜索 文件夹查找 搜索所有文件 全文检索 global search regex quanju quanjuchazhao qjcz',9],
 ['workspaceReplace','跨文件替换 · 预览后应用','查找','','预览修改并勾选要替换的文件','批量替换 全局替换 replace all files batch kua wenjian tihuan kwjth',5],
 ['undoWorkspaceReplace','撤销上次跨文件替换','查找','','整批恢复替换前的内容','恢复批量替换 撤销批量替换 回退批量替换 undo replace rollback',0],
 ['source','切换源码模式','视图','⌘/ · ⌘⇧M','在源码和即时预览之间切换','原文 预览 markdown source preview yuanma ym',5],
 ['sidebar','显示或隐藏文件树','视图','⌘⇧B','显示或隐藏左侧文件与搜索','侧栏 侧边栏 sidebar tree celan cl',1],
 ['outline','展开本篇大纲','视图','','按标题跳转文稿位置','目录 标题导航 outline headings dagang dg',4],
 ['foldSection','折叠或展开本节','视图','','按标题折叠本节正文与子节','折叠章节 展开 fold section',0],
 ['copyHeadingLink','复制本节链接','导航','','复制当前标题的 Markdown 锚点链接','引用 章节 锚点 copy heading link',0],
 ['zoomIn','放大界面','视图','⌘= · ⌘⇧=','放大整个窗口的显示比例','缩放 放大 zoom in',0],
 ['zoomOut','缩小界面','视图','⌘-','缩小整个窗口的显示比例','缩放 缩小 zoom out',0],
 ['zoomReset','恢复实际大小','视图','⌘0','将界面恢复为 100%','重置缩放 默认大小 zoom reset',0],
 ['appearance','外观与主题','视图','','设置主题、字号和正文宽度','字体 颜色 深色模式 theme font appearance zhuti zt',6],
 ['focus','专注模式','视图','⌘⌥⇧F','收起界面，集中写作','沉浸 无干扰 focus zen zhuanzhu zz',1],
 ['reading','切换只读阅读模式','视图','⌘⇧R','阅读时保护正文，避免误改','只读 禁止编辑 退出阅读模式 read only reading yuedu yd',1],
 ['statistics','文稿与选区统计','工具','','查看全文或选区的字数与行数','字数 统计 word count statistics zishu zs',2],
 ['settings.saving','设置 · 保存与恢复','工具','','打开自动保存、光标位置与会话恢复设置','自动保存 草稿 保存设置 autosave recovery',0],
 ['settings.editing','设置 · 编辑与输入','工具','','打开折行、缩进和拼写检查设置','编辑设置 拼写 缩进 折行 writing spellcheck',0],
 ['settings.shortcuts','设置 · 自定义快捷键','工具','','直接打开快捷键筛选与录制','设置 改键 快捷键冲突 keybindings',0],
 ['settings.export','设置 · 导出排版','工具','','打开纸张、方向和边距设置','导出设置 打印设置 pdf 纸张 边距',0],
 ['preferences','编辑设置','工具','⌘,','自动保存、折行、缩进与导出排版','偏好 设置 自动保存 自动换行 自动折行 缩进 打字机 settings preferences shezhi sz',5],
 ['openLink','打开光标处的链接','导航','⌘⌥Enter','打开当前位置的 Markdown 链接','超链接 open link',0],
 ['back','返回链接位置','导航','⌘⌥←','返回上一个文稿位置','后退 back history',0],
 ['forward','前进链接位置','导航','⌘⌥→','前进到下一个文稿位置','forward history',0],
 ['goTo','跳转行列','导航','⌘L','输入行号，或行号:列号','跳到行 goto line tiaozhuan tz',1],
 ['goToLineSelection','跳转并选中整行','导航','','跳到指定行并选中该行正文','选中整行 行号 select whole line',0],
 ['previousTab','上一个标签','导航','⌘⇧[','切换到上一个打开的文稿','previous tab',0],
 ['nextTab','下一个标签','导航','⌘⇧]','切换到下一个打开的文稿','next tab',0],
 ['reopen','恢复关闭的标签','文稿','⌘⇧T','读取磁盘内容并恢复关闭位置','误关 找回标签 恢复误关标签 重新打开标签 重新打开 reopen closed tab huifu hfbq',6],
 ['closeTab','关闭当前标签','文稿','⌘W','关闭前确认未保存的修改','close tab',0],
 ['versions','版本历史','文稿','','预览或恢复保存前的版本','历史版本 旧版本 恢复文稿 version history recovery banben bb',3],
 ['compareDisk','比较磁盘版本','文稿','','比较或合并外部修改','冲突 合并 磁盘对比 diff compare merge conflict',1],
 ['pasteMatchingStyle','粘贴并匹配样式','编辑','⌘⌥⇧V','以纯文本粘贴剪贴板内容','纯文本粘贴 无格式粘贴 paste plain text',0],
 ['copySelectionMarkdown','复制选区的 Markdown','编辑','','复制所选文字及原始 Markdown 标记','源码 复制选区 copy markdown',0],
 ['renumberOrderedList','重新编号有序列表','编辑','','整理光标所在列表或选区内的同级项目编号','数字列表 批量编号 renumber ordered list',0],
 ['copyCurrentLine','复制当前行','编辑','','复制光标所在行，保留原始行尾','复制行 copy line',0],
 ['selectWholeLines','选中整行','编辑','','从行首选到换行处，支持多行选区','选行 select whole lines',0],
 ['joinLines','合并行','编辑','','合并选区内的行，单行时与下一行合并','连接行 合并所选行 join lines',0],
 ['deleteWholeLines','删除整行','编辑','','删除光标或选区所在的行，可撤销','删行 delete lines',0],
 ['insertLineAbove','在上方插入空行','编辑','','沿用首行缩进，在新行开始输入','上方新建行 insert line above',0],
 ['insertLineBelow','在下方插入空行','编辑','','沿用末行缩进，在新行开始输入','下方新建行 insert line below',0],
 ['duplicateLinesUp','复制所选行到上方','编辑','⌥⇧↑','在上方插入所选行的副本','重复行 向上复制行 duplicate lines up',0],
 ['duplicateLinesDown','复制所选行到下方','编辑','⌥⇧↓','在下方插入所选行的副本','重复行 向下复制行 duplicate lines down',0],
 ['moveSelectedLinesUp','上移所选行','编辑','⌥↑','将光标或选区所在的行向上移动','移动行 move line up',0],
 ['moveSelectedLinesDown','下移所选行','编辑','⌥↓','将光标或选区所在的行向下移动','移动行 move line down',0],
 ['undo','撤销','编辑','⌘Z','撤销当前文稿上一步修改','undo chexiao cx',3],
 ['redo','重做','编辑','⌘⇧Z','恢复刚撤销的修改','redo chongzuo cz',0],
 ['tableTools','表格工具','资源','','在当前表格插入行列或调整对齐','表格行列 添加列 table rows columns biaoge bg',1],
 ['cell','编辑单元格','资源','','编辑光标所在的表格单元格','表格内容 cell edit',0],
 ['imageSettings','图片设置','资源','','修改当前位置图片的尺寸和说明','图片大小 图片尺寸 image size resize',1],
 ['imageImport','导入本地图片','资源','⌘⌥I','复制图片并插入文稿','添加图片 插入图片 插入照片 image import picture tupian tp',3],
 ['toggleTask','切换任务完成状态','编辑','⌘Enter','勾选或取消当前任务','待办 完成 todo task check',0],
 ['export','导出文稿…','导出','⌘P','预览并打印，保存 PDF 或导出 HTML','打印 输出 print export daochu dc',9],
 ['exportPDF','导出 PDF','导出','⌘⇧E','按当前主题与排版导出 PDF','打印 输出 pdf export print daochu dc',7],
 ['exportHTML','导出 HTML','导出','⌘⌥⇧E','导出可在浏览器阅读的 HTML','网页 html export webpage daochu',1],
 ['help','操作指南与快捷键','帮助','⌘⇧/','搜索用法并打开对应操作','帮助 入门 教程 使用说明 快捷键 help guide shortcuts tutorial bangzhu bz',6],
 ['commands','命令面板','工具','⌘⇧P','搜索全部操作','命令 搜索功能 command palette mingling ml',0]
];
const formatAliases={bold:'粗体 bold jiacu jc chuti ct',italic:'倾斜 italic xieti xt',strike:'划掉 strikethrough shanchuxian',inlineCode:'内联代码 inline code hangneidaima',link:'超链接 link lianjie lj',image:'图片路径 image markup tupian',codeBlock:'围栏 代码段 code block daima dm',table:'新建表格 创建表格 table biaoge bg',footnote:'注释 脚注 footnote jiaozhu',horizontalRule:'水平线 分割线 horizontal rule',pageBreak:'打印 换页 分页符 page break pagebreak PDF fenyefu',paragraph:'普通段落 paragraph zhengwen',bulletList:'项目列表 bullet unordered list',orderedList:'编号列表 ordered list',taskList:'待办清单 复选框 todo task list',quote:'引述 blockquote yinyong yy'};
export function shortcutLabel(binding){return binding.replace('Mod-','⌘').replace('Alt-','⌥').replace('Shift-','⇧').replace(/([a-z])$/,c=>c.toUpperCase());}
export function createCommandCatalog(shortcuts){return [...definitions.map(([id,title,group,shortcut,description,aliases,priority])=>({id,title,group,shortcut,description,aliases,priority})),...shortcuts.map(item=>({id:'format.'+item.action,title:item.title,group:'格式',shortcut:shortcutLabel(item.binding),description:'修改选区或当前位置；可用 ⌘Z 撤销',aliases:formatAliases[item.action]||`标题 heading h${item.action.replace('heading','')}`,priority:item.action==='bold'?4:0,editable:true}))].map(command=>({...command,editable:command.editable||['attachment','tableTools','cell','imageSettings','imageImport','toggleTask','undo','redo','pasteMatchingStyle','moveSelectedLinesUp','moveSelectedLinesDown','duplicateLinesUp','duplicateLinesDown','renumberOrderedList','joinLines','deleteWholeLines','insertLineAbove','insertLineBelow'].includes(command.id)}));}
export function commandUnavailable(command,context){
 if(['export','exportPDF','exportHTML'].includes(command.id)&&context.exporting)return '正在导出，请等待当前任务完成';
 if(command.editable&&context.readOnly)return '当前为只读阅读模式，退出后可编辑';
 if(['reveal','attachment','versions','compareDisk'].includes(command.id)&&!context.hasPath)return '先保存或打开一份本地文稿';
 if(command.id==='copySelectionMarkdown'&&context.hasSelection===false)return '请先选择要复制的文字';
 if(command.id==='reopen'&&!context.canReopen)return '当前没有可恢复的关闭标签';
 return '';
}
const normalize=value=>String(value||'').normalize('NFKC').toLocaleLowerCase().replace(/[\s·+_-]+/g,' ').trim();
export function normalizeShortcut(value){
 let text=String(value).normalize('NFKC').toLowerCase().replace(/command|cmd|meta/g,'⌘').replace(/control|ctrl/g,'⌃').replace(/option|opt|alt/g,'⌥').replace(/shift/g,'⇧').replace(/mod/g,'⌘').replace(/return|enter/g,'↵').replace(/arrowleft/g,'←').replace(/arrowright/g,'→').replace(/[\s+-]/g,'');
 const modifiers=['⌘','⌃','⌥','⇧'].filter(mod=>text.includes(mod)).join('');text=text.replace(/[⌘⌃⌥⇧]/g,'');return modifiers+text;
}
function matchScore(field,needle){if(field===needle)return 1000;if(field.startsWith(needle))return 800;if(field.includes(needle))return 650-field.indexOf(needle);let at=0,gaps=0,last=-1;for(let i=0;i<field.length&&at<needle.length;i++)if(field[i]===needle[at]){if(last>=0)gaps+=i-last-1;last=i;at++;}return at===needle.length?Math.max(1,120-gaps):-Infinity;}
export function createCommandSearch(commands){
 const indexed=commands.map((command,index)=>({command,index,fields:[normalize(command.title),...String(command.aliases||'').split(/\s+/).map(normalize),normalize(command.description),normalize(command.group)],shortcuts:command.shortcut.split(' · ').map(normalizeShortcut)}));
 return (query,{recent=[],context={}}={})=>{
  const needle=normalize(String(query).slice(0,200)),tokens=needle.split(/\s+/).filter(Boolean),shortcut=normalizeShortcut(query);
  return indexed.map(({command,index,fields,shortcuts})=>{
   let score=(command.priority||0)*10;
   if(needle){if(shortcut.includes('⌘')&&shortcuts.includes(shortcut))score=10000;else{score=0;for(const token of tokens){const scores=fields.map((field,i)=>matchScore(field,token)+(i===0?80:0));const best=Math.max(...scores);if(!Number.isFinite(best)){score=-Infinity;break;}score+=best;}if(fields[0]===needle)score+=500;}}
   else if(recent.includes(command.id))score=10000-recent.indexOf(command.id)*100;
   return {...command,score,index,disabledReason:commandUnavailable(command,context),recent:!needle&&recent.includes(command.id)};
  }).filter(item=>Number.isFinite(item.score)).sort((a,b)=>b.score-a.score||a.index-b.index);
 };
}
