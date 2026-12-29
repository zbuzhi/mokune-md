import {deleteByWord,moveByWord,protectGlyphs,selectOccurrences} from './word-navigation.js';
import {moveOnRenderedLine} from './visual-navigation.js';
import {chineseLabelSyntax} from './chinese-label-emphasis.mjs';
import {selectionComponents} from './selection-feedback.js';
import {selectionHistory,dispatchWithSelection} from './selection-history.mjs';
import {documentWordCount,selectionWordCount} from './text-stats.mjs';
import {textSelectionLayer} from './text-selection-layer.js';
import {createExportPanel} from './export-panel.js';
import {createConflictMerge} from './conflict-merge.js';
import {mergeAuthorization,setMergeAuthorization,mergeHistory,mergeTextChanges} from './conflict-model.mjs';
import {createResourceManager} from './resource-manager.js';
import {attachmentMarkdown,resourceHistory} from './resource-model.mjs';
import {maintainLinks} from './link-maintenance.mjs';
import {Prec,EditorState,Compartment,Text} from '@codemirror/state';
import {EditorView,keymap,drawSelection,highlightSpecialChars,highlightActiveLine,lineNumbers,highlightActiveLineGutter,scrollPastEnd} from '@codemirror/view';
import {defaultKeymap,history,historyKeymap,indentWithTab,undo,redo,isolateHistory} from '@codemirror/commands';
import {markdown,markdownLanguage} from '@codemirror/lang-markdown';
import {languages} from '@codemirror/language-data';
import {syntaxTree,syntaxHighlighting,HighlightStyle,bracketMatching,foldGutter,foldKeymap,foldedRanges,codeFolding,indentUnit} from '@codemirror/language';
import {searchKeymap,search,openSearchPanel,closeSearchPanel} from '@codemirror/search';
import {closeBrackets,closeBracketsKeymap} from '@codemirror/autocomplete';
import {tags,classHighlighter} from '@lezer/highlight';
import themes from './themes.json';
import {themeVariables,contentWidth} from './theme-style.mjs';
import {parseTheme,serializeTheme} from './theme-library.mjs';
import {continueListItem,orderedListNumbering} from './list-edit.mjs';
import {editWholeLines,lineCommands,currentLinesText,moveLines,duplicateLines,logicalLineBoundary} from './line-edit.mjs';
import {preservePasteIndent} from './paste-indent.mjs';
import {decodeSource,encodeSource,sourceExtensions,restoreEols,selectedMarkdown} from './source.mjs';
import {taskPreview,toggleCurrentTask} from './task-preview.js';
import {frontMatter} from './extended-markdown.mjs';
import {extensionPreview,configureExtendedPreview,metadataSourceStyle} from './extension-preview.js';
import {livePreview} from './live-preview.js';
import {compositionGuard,finishCommitBeforeKey,isComposing as editorIsComposing} from './composition.js';
import {createDocumentSearchPanel,documentSearchUI,restoreSearchSelection} from './document-search.js';
import {createSidebarResize} from './sidebar-resize.js';
import {blockPreview,previewConfiguration,setImageBase,previewAssets,configureVisualTools} from './block-preview.js';
import {scientificPreview,scientificConfiguration,setPreviewPalette,renderScientific,createScientificScope,bindScientificScope,releaseScientificScope,scientificCacheSize} from './scientific-preview.js';
import {loadExportEngine,highlightCode} from './export-client.js';
import {createFloatingOutline,revealPosition} from './floating-outline.js';
import {createFileTree} from './file-tree.js';
import shortcuts from './shortcuts.json';
import {createShortcutHints} from './shortcut-hints.js';
import {richPreview,configureRichPreview,visibleTextSelection} from './rich-preview.js';
import {createMediaViewer} from './media-viewer.js';
import {codeLanguage,configureCodeLanguage} from './code-language.js';
import {createPreferences} from './preferences.js';
import {setupStatusDetails} from './status-details.js';
import {createKeybindingSettings} from './keybindings-ui.js';
import {bindingFromEvent,formatBinding} from './keybindings-model.mjs';
import {createSpelling} from './spelling.js';
import {createInputHistory} from './input-history.mjs';
import {createReadingPositions} from './reading-position.js';
import {createComparison} from './comparison.js';
import {createDocumentStats} from './document-stats.js';
import {linkAt,anchorPosition} from './link-model.mjs';
import {tableOperation} from './table-tools.mjs';
import {tableColumnLabel} from './table-transfer.mjs';
import {imageMarkdown} from './image-import.mjs';
import {createUtilityPanel} from './utility-panel.js';
import {createCommandCatalog,createCommandSearch,commandUnavailable} from './command-model.mjs';
import {createHelpGuide} from './help-guide.js';
import {createActionMenu} from './action-menu.js';
import {createWorkspaceSearch} from './workspace-search.js';
import {createWorkspaceReplacement} from './workspace-replacement.js';
import {createFileSearch,parseLocation,quickOpenPaths} from './utility-model.mjs';
import {createTabs} from './tabs.js';
import {saveFeedback} from './save-feedback.mjs';
import {restoreEditorFocus} from './editor-focus.js';
import {exportLayout} from './export-layout.mjs';
import {createVisualEditor} from './visual-editor.js';
import {cellModel,pictureModel,pictureChanges} from './visual-model.mjs';
import {imageLocation} from './preview-model.mjs';
import {formatCommands} from './formatting.mjs';

const $=id=>document.getElementById(id);
const native=!!window.webkit?.messageHandlers?.mokune;
const modeConfig=new Compartment(),colorConfig=new Compartment(),readingConfig=new Compartment(),preferencesConfig=new Compartment();
let view,sourceField,revision=0,savedRaw='',hasPath=false,composing=false,saveQueued=false,queuedMode=null;
let mediaBusy=false,deferredMediaLoad=null,searchComposing=false,navigationComposing=false,auxiliaryComposing=false,closingBatch=false,canReopenClosedTabs=false;
function isComposing(owner){return editorIsComposing(owner)||(owner===view&&(searchComposing||navigationComposing||auxiliaryComposing));}
let fileWriteRestricted=false;
let missingSessionPath='';
function renderMissingSessionFiles(){
  const count=tabItems.filter(tab=>tab.missingSessionPath).length;
  const button=$('missing-session-files');
  button.hidden=count===0;
  button.textContent=`${count} 份原文稿待定位`;
}
$('missing-session-files').onclick=()=>{
  utilityPanel.open({
    title:'会话中无法打开的原文稿',placeholder:'搜索文稿名或原路径…',
    search:query=>tabItems.filter(tab=>tab.missingSessionPath&&`${tab.name} ${tab.missingSessionPath}`.toLowerCase().includes(query.toLowerCase()))
      .map(tab=>({id:tab.id,title:tab.name,detail:tab.missingSessionPath})),
    choose:tab=>{
      if(tab.id===activeTabID)showMissingSessionPath();
      else selectTab(tab.id);
    }
  });
};
function showMissingSessionPath(){if(missingSessionPath)showNotice('无法打开原文稿 · '+missingSessionPath+'。会话副本已保留。');}
const savingSources=new Map();let saveSerial=0;let saveFailure=null,lastSavedAt=null,lastSuccessfulSave=-1,feedbackRaw=null,feedbackBaseline=null;
let autosaveTimer,draftTimer,outlineTimer,conflicted=false,filename='未命名.md';
let documentKey='',missingFile=false,pendingPreferences=false,activeTabID=null,closing=false,closingTabID=null,deferredTabLoad=null;
const tabStates=new Map(),closedTabs=new Set();let tabItems=[],recentlyClosed=[];
const tabBar=createTabs({select:selectTab,close:closeTab,reopen:reopenClosedTab,showClosed:showRecentlyClosed,keepPreview:id=>send('keepPreviewTab',{id}),pin:(id,pinned)=>{stashTab();send('setTabPinned',{id,pinned});},reorder:ids=>{stashTab();send('reorderTabs',{ids});},closeGroup:(operation,id)=>{stashTab();send('closeTabs',{operation,id});},focusEditor:()=>restoreEditorFocus(view),canInteract:()=>!!view&&!isComposing(view)&&!mediaBusy&&!closingBatch&&!document.querySelector('dialog[open]')});
let settings;
try {settings=JSON.parse(localStorage.getItem('mokune.settings')||'{}');} catch {settings={};}
settings={exportPaper:'a4',exportOrientation:'portrait',exportMargin:14,exportScale:'100',exportLightPrint:false,exportRunningMarks:false,theme:'paper',interfaceZoom:100,readingFont:'system',fontSize:17,width:720,followSystem:false,lightTheme:'paper',darkTheme:'graphite',outlinePosition:'right',outlinePinned:false,autoSave:true,rememberPosition:true,resumeLastDocument:true,softWrap:true,typewriter:false,tabSize:2,spellCheck:false,spellLanguage:'en_US',keybindings:{},...settings};
const zoomSteps=[80,90,100,110,125,150,175,200];
const zoomDirections={zoomIn:1,zoomOut:-1,zoomReset:0};
if(!zoomSteps.includes(settings.interfaceZoom))settings.interfaceZoom=100;
settings.readingFont=settings.readingFont==='theme'?'theme':'system';
settings.spellCheck=settings.spellCheck===true;settings.spellLanguage=['en_US','en_GB'].includes(settings.spellLanguage)?settings.spellLanguage:'en_US';
const commandCatalog=createCommandCatalog(shortcuts),recentCommands=[];let searchCommands=createCommandSearch(commandCatalog);
const keybindingSettings=createKeybindingSettings({catalog:commandCatalog,settings,persist:persistSettings,request:requestUtility,send,native,isComposing,getView:()=>view,onChange:applyKeybindings});
let customThemes=[];try{const stored=JSON.parse(localStorage.getItem('mokune.customThemes')||'[]');if(Array.isArray(stored))customThemes=stored.slice(0,20).map(t=>({...parseTheme(serializeTheme(t),themes[0]),id:typeof t.id==='string'&&/^custom-[a-z0-9-]+$/.test(t.id)?t.id:'custom-restored'}));}catch{}
themes.push(...customThemes);
let sourceMode=false,reading=false,previewPending=false,previewTimer,scientificScope;
let appliedTheme='';
let inputEvents=[];
setupStatusDetails();
const toolbar=document.querySelector('.toolbar');
function fitToolbar(){
 toolbar.classList.toggle('toolbar-compact',toolbar.clientWidth<=560);
}
new ResizeObserver(fitToolbar).observe(toolbar);
fitToolbar();
function updateWindowActivity(active=document.hasFocus()){
 document.body.classList.toggle('window-inactive',!active);
}
if(!native){
 window.addEventListener('focus',()=>updateWindowActivity(true));
 window.addEventListener('blur',()=>updateWindowActivity(false));
 updateWindowActivity();
}
const floatingOutline=createFloatingOutline({getView:()=>view,settings,persist:persistSettings,copyText:text=>native?requestUtility('copyDocumentText',{text}):navigator.clipboard.writeText(text),feedback:editorFeedback});
const fileTree=createFileTree({send,getView:()=>view,isComposing,copyPath:payload=>requestUtility('copyWorkspacePath',payload),openPreview:item=>openWorkspaceLocation(item,true)});
function sendCompositionState(){send('composition',{active:composing||searchComposing||navigationComposing||auxiliaryComposing});}
function navigationComposition(active){navigationComposing=active;sendCompositionState();if(!active&&saveQueued&&!isComposing(view)){const queued=saveQueued;saveQueued=false;save(queued.saveAs,queued.extra);}}
function navigationPermitted(){return !!view&&!isComposing(view)&&!mediaBusy&&!closingBatch&&!document.querySelector('dialog[open]');}
const utilityPanel=createUtilityPanel({getView:()=>view,isComposing,canOpen:()=>!mediaBusy&&!closingBatch,onComposition:navigationComposition,onError:error=>showNotice(error.message)});
const helpGuide=createHelpGuide({getView:()=>view,isComposing,canOpen:()=>!mediaBusy&&!closingBatch,getCommands:availableCommands,run:runCommand,showCommands,formatText:rewriteShortcutHints,onComposition:navigationComposition});
const commonActions=createActionMenu({button:$('more-actions'),getView:()=>view,getCommands:availableCommands,run:runCommand,canOpen:navigationPermitted});
function openWorkspaceLocation({path,line,column,length,workspaceToken},preview=false){
 stashTab();
 send('openWorkspaceFile',{path,line,column,length,workspaceToken,...(preview?{preview:true}:{})});
}
const workspaceSearch=createWorkspaceSearch({cancelExport:()=>$('cancel-export').click(),getView:()=>view,isComposing,canOpen:()=>!mediaBusy&&!closingBatch,cancel:payload=>send('cancelWorkspaceSearch',payload),search:options=>{stashTab();return requestUtility('searchWorkspace',options);},openResult:openWorkspaceLocation,openFolder:()=>send('openFolder'),copyLocation:text=>native?requestUtility('copyDocumentText',{text}):navigator.clipboard.writeText(text),previewReplacement:(options,replacement)=>workspaceReplacement.open(options,replacement),undoReplacement:()=>workspaceReplacement.open(workspaceSearch.options(),'',true)});
const positions=createReadingPositions({getView:()=>view,getKey:()=>documentKey,settings,isComposing});
const spelling=createSpelling({getView:()=>view,isComposing:owner=>isComposing(owner)||mediaBusy||closingBatch||!!document.querySelector('dialog[open]'),getSettings:()=>settings,request:payload=>native?requestUtility('spellcheck',payload):Promise.reject(new Error('英文拼写检查请在 Mac 应用中使用。')),onError:error=>showNotice(error.message)});
const preferences=createPreferences({settings,persist:persistSettings,onChange:applyEditorPreferences,getView:()=>view,isComposing,keybindings:keybindingSettings,onComposition:navigationComposition,onClose:()=>spelling.refresh()});
const comparison=createComparison({getView:()=>view,isComposing,onOpenChange:active=>{
 if(active){clearTimeout(autosaveTimer);clearTimeout(draftTimer);}
 mediaPanel(active);
 if(!active)scheduleSave();
}});
const conflictMerge=createConflictMerge({getView:()=>view,isComposing,onOpenChange:active=>{if(active){stashTab();clearTimeout(autosaveTimer);clearTimeout(draftTimer);}mediaPanel(active);if(!active)scheduleSave();}});
const documentStats=createDocumentStats({getView:()=>view,getRaw:currentRaw,isComposing,
 getFormat:()=>['Markdown',$('encoding').textContent,$('eol').textContent].join(' · ')});
let deferredVisualLoad=null;const deferredVisualMessages=[];
const visualEditor=createVisualEditor({getView:()=>view,isComposing,onError:message=>showNotice(message),onFeedback:editorFeedback,onOpenChange:visualPanelChanged,onReplace:()=>native?requestUtility('importLocalImage',{purpose:'replace'}):Promise.reject(new Error('请在 Mac 应用中替换本地图片。')),onReveal:reference=>requestUtility('revealImage',{reference:reference.replace(/^<|>$/g,'')})});
function mediaPanel(active){mediaBusy=active;send('editingPanel',{active});if(!active){flushLinkMaintenance();applyTheme();if(deferredMediaLoad){const payload=deferredMediaLoad;deferredMediaLoad=null;queueMicrotask(()=>window.mokune.receive(payload));}}}
const mediaViewer=createMediaViewer({canOpen:()=>!!view&&!isComposing(view)&&!visualEditor.isOpen(),onOpenChange:mediaPanel});
let resourceHistorySnapshot={documents:[],complete:true};
function captureResourceHistory(){const tabs=[...tabStates].filter(([id])=>id!==activeTabID).map(([id,t])=>({id,path:t.documentKey,name:t.filename,state:t.state}));tabs.push({id:activeTabID,path:documentKey,name:filename,state:view.state});resourceHistorySnapshot=resourceHistory(tabs,state=>state.update({effects:readingConfig.reconfigure([EditorState.readOnly.of(false)])}).state);}
const resourceManager=createResourceManager({request:(command,payload)=>native?requestUtility(command,payload):Promise.reject(new Error('请在 Mac 应用中管理本地资源。')),send,getView:()=>view,isComposing,history:()=>resourceHistorySnapshot,onOpenChange:active=>{if(active){stashTab();captureResourceHistory();clearTimeout(autosaveTimer);clearTimeout(draftTimer);}mediaPanel(active);if(!active)scheduleSave();},navigate:(item,scanID)=>send('resourceNavigate',{scanID,documentID:item.documentID,path:item.path,line:item.line})});
const workspaceReplacement=createWorkspaceReplacement({getView:()=>view,isComposing,request:payload=>requestUtility('workspaceReplace',payload),applyUpdates:applyReplacementUpdates,onComplete:canUndo=>workspaceSearch.setCanUndo(canUndo),review:openWorkspaceLocation,onOpenChange:active=>{if(active){stashTab();clearTimeout(autosaveTimer);clearTimeout(draftTimer);}mediaPanel(active);if(!active){workspaceSearch.refresh();scheduleSave();}}});
const sidebarResize=createSidebarResize({settings,persist:persistSettings,getView:()=>view,canStart:()=>!!view&&!isComposing(view)&&!mediaBusy&&!closingBatch&&!document.querySelector('dialog[open]'),onChange:active=>{if(active){stashTab();clearTimeout(autosaveTimer);clearTimeout(draftTimer);}mediaPanel(active);if(!active){workspaceSearch.flush();scheduleSave();}}});
const shortcutHints=createShortcutHints({native,getBinding:id=>keybindingSettings.label(id),canShow:()=>!!view&&!isComposing(view)&&!visualEditor.isOpen()&&!document.querySelector('dialog[open]')});
function visualPanelChanged(active){
  send('editingPanel',{active});
  if(active){clearTimeout(autosaveTimer);clearTimeout(draftTimer);return;}
  applyTheme();scheduleSave();flushImages();
  if(deferredVisualLoad){const payload=deferredVisualLoad;deferredVisualLoad=null;queueMicrotask(()=>window.mokune.receive(payload));}
  flushLinkMaintenance();
  for(const payload of deferredVisualMessages.splice(0))queueMicrotask(()=>window.mokune.receive(payload));
}
async function relinkBrokenImage(owner,position,reference){
 if(!native||owner!==view||!navigationPermitted()||visualEditor.isOpen()||owner.state.readOnly)return;
 const doc=owner.state.doc,key=documentKey;
 try{
  const model=pictureModel(doc.toString(),position);
  const location=model&&imageLocation(model.reference,previewAssets(owner.state).imageBase);
  if(!location?.url?.startsWith('mokune-image:')||new URL(location.url).searchParams.get('path')!==reference)return;
  const result=await requestUtility('importLocalImage',{purpose:'relink'});
  if(result.cancelled||!result.reference)return;
  if(owner!==view||owner.state.doc!==doc||documentKey!==key||owner.state.readOnly||!navigationPermitted()||visualEditor.isOpen()){
   if(owner===view)showNotice('文稿已变化，未更改图片引用。');
   return;
  }
  const changes=pictureChanges(model,{reference:result.reference});
  if(changes.length){
   owner.dispatch({changes,annotations:isolateHistory.of('full'),userEvent:'input.visual'});
   editorFeedback('已重新定位图片 · ⌘Z 撤销');
  }
  restoreEditorFocus(owner);
 }catch(error){if(owner===view)showNotice(error.message);}
}
configureVisualTools({error:message=>showNotice(message),copyText:async (text,message='已复制表格，可粘贴到 Excel / Numbers。')=>{if(native)await requestUtility('copyTableText',{text});else await navigator.clipboard.writeText(text);showNotice(message);},inspectImage:native?reference=>requestUtility('inspectLocalImage',{reference}):undefined,relink:native?relinkBrokenImage:undefined,source:(owner,position)=>{if(owner!==view||isComposing(view))return;setMode(true);owner.dispatch({selection:{anchor:Math.min(position,owner.state.doc.length)},effects:EditorView.scrollIntoView(position,{y:'nearest'})});owner.focus();},align:(owner,position,align,doc)=>{if(owner!==view||owner.state.doc!==doc||isComposing(view)||view.state.readOnly)return;try{const model=pictureModel(doc.toString(),position),changes=pictureChanges(model,{title:model.title,width:model.width,height:model.height,align});if(changes.length)owner.dispatch({changes,annotations:isolateHistory.of('full')});}catch(error){showNotice(error.message);}},resizeStart:()=>mediaPanel(true),resizeEnd:()=>mediaPanel(false),resize:(owner,position,size,doc)=>{if(owner!==view||owner.state.doc!==doc||isComposing(view)||view.state.readOnly)return;try{const model=pictureModel(doc.toString(),position),changes=pictureChanges(model,{title:model.title,width:Math.round(size.width)+'px',height:Math.round(size.height)+'px'});if(changes.length){mediaBusy=false;try{owner.dispatch({changes,annotations:isolateHistory.of('full')});}finally{mediaBusy=true;}}}catch(error){showNotice(error.message);}},finishInline:()=>visualEditor.finishInline(),cell:(owner,position,row,column,anchor)=>{if(owner===view)visualEditor.cell(position,row,column,anchor);},inlineCell:(owner,position,row,column,host,point)=>{if(owner===view)visualEditor.inlineCell(position,row,column,host,point);},image:(owner,position)=>{if(owner===view)visualEditor.image(position);}});
configureExtendedPreview(chosenTheme);
configureRichPreview({link:reference=>openLink(reference),edit:position=>{if(isComposing(view))return;setMode(true);view.dispatch({selection:{anchor:position},effects:EditorView.scrollIntoView(position,{y:'nearest'})});view.focus();}});
configureCodeLanguage((owner,position,anchor)=>{
 if(owner!==view||isComposing(view)||view.state.readOnly)return;const doc=owner.state.doc,line=doc.lineAt(position),match=line.text.match(/^([ \t]*(?:`{3,}|~{3,}))([^\n]*)$/);if(!match)return;
 const options=[{name:'纯文本',alias:['text','plaintext']},...languages,{name:'Mermaid',alias:['mermaid']},{name:'LaTeX',alias:['latex','math','tex']}];
 utilityPanel.open({anchor,title:'代码语言',placeholder:'搜索语言，如 Java、Python、JS…',search:query=>options.filter(item=>[item.name,...item.alias||[]].some(value=>value.toLowerCase().includes(query.trim().toLowerCase()))).map(item=>({title:item.name,detail:(item.alias||[]).join(' / '),language:(item.alias?.[0]||item.name).toLowerCase()})),choose:item=>{if(view!==owner||owner.state.doc!==doc||isComposing(view)||view.state.readOnly)return;owner.dispatch({changes:{from:line.from+match[1].length,to:line.to,insert:item.language==='text'?'':item.language},annotations:isolateHistory.of('full')});owner.focus();}});
});
document.addEventListener('click',event=>{const node=event.target.closest('.md-image-preview img,.md-rich-preview img,.scientific-preview-frame svg');if(node&&view?.dom.contains(node)&&!event.target.closest('button')){event.preventDefault();mediaViewer.open(node,view);}},true);
const pendingImages=new Map(),deferredImages=[],deferredTransfers=[];
const utilityRequests=new Map();let utilitySerial=0;
function requestUtility(command,payload={}){const id='utility-'+(++utilitySerial);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{utilityRequests.delete(id);reject(new Error('操作等待超时，请重试。'));},['importLocalImage','importAttachment','resourceCleanup','resourcePreview','searchWorkspace','copyBeforeVersionRestore'].includes(command)?600000:20000);utilityRequests.set(id,{resolve,reject,timer});send(command,{id,...payload});});}
function showQuickOpen(){
  let indexPromise,openedRoot,paths;
  utilityPanel.open({
    title:'快速打开',
    placeholder:'输入文件名或路径…',
    pageSize:50,
    search:async query=>{
      indexPromise??=requestUtility('queryWorkspaceFiles').then(files=>{
        openedRoot=files.rootPath?.replace(/\/$/,'');
        paths=quickOpenPaths(files.items);
        return {...files,find:createFileSearch(files.items)};
      });
      const files=await indexPromise;
      return {items:files.find(query),message:files.truncated?'仅索引前 10,000 份文稿。':''};
    },
    present:item=>({...item,detail:paths?.get(item.path),badge:openedRoot!==undefined&&tabItems.some(tab=>tab.path===openedRoot+'/'+item.path)?'已打开':''}),
    choose:item=>indexPromise.then(files=>openWorkspaceLocation({path:item.path,workspaceToken:files.token})),
    preview:item=>indexPromise.then(files=>openWorkspaceLocation({path:item.path,workspaceToken:files.token},true))
  });
}

function preferenceExtensions(){return [EditorState.tabSize.of([2,4,8].includes(settings.tabSize)?settings.tabSize:2),indentUnit.of(' '.repeat([2,4,8].includes(settings.tabSize)?settings.tabSize:2)),...(settings.softWrap?[EditorView.lineWrapping]:[]),...(settings.typewriter?[scrollPastEnd()]:[])];}
function centerTyping(owner){if(!settings.typewriter)return;requestAnimationFrame(()=>{if(owner===view&&!isComposing(owner)&&owner.hasFocus)owner.dispatch({effects:EditorView.scrollIntoView(owner.state.selection.main.head,{y:'center'})});});}
function applyEditorPreferences(){if(isComposing(view)){pendingPreferences=true;return;}if(view){view.dispatch({effects:preferencesConfig.reconfigure(preferenceExtensions())});scheduleSave();}spelling.refresh();send('preferences',{resumeLastDocument:settings.resumeLastDocument});}
function locationPoint(){const head=view.state.selection.main.head,line=view.state.doc.lineAt(head);return {line:line.number,column:head-line.from+1};}
function openLink(reference){if(!view||isComposing(view))return;reference||=linkAt(view.state.doc.toString(),view.state.selection.main.head);if(!reference){showNotice('请将光标放入 Markdown 链接，或按住 ⌘ 点击链接。');return;}if(!hasPath&&reference.startsWith('#')){jumpAnchor(reference);return;}send('openDocumentLink',{reference,...locationPoint()});}
function jumpAnchor(fragment){const position=anchorPosition(view.state.doc.toString(),fragment);if(position===null){showNotice('没有找到对应的标题锚点：'+fragment);return;}view.dispatch({selection:{anchor:position},effects:revealPosition(view.state,position),scrollIntoView:true});view.focus();}
function navigateHistory(direction){if(view&&!isComposing(view))send('navigateHistory',{direction,...locationPoint()});}
const linkNavigation=EditorView.domEventHandlers({click(event,owner){if(isComposing(owner))return false;const anchor=event.target.closest('a');if(!anchor&&!event.metaKey&&!reading)return false;const position=owner.posAtCoords({x:event.clientX,y:event.clientY}),reference=anchor?.getAttribute('href')||linkAt(owner.state.doc.toString(),position??owner.state.selection.main.head);if(!reference)return false;event.preventDefault();openLink(reference);return true;}});
function showTableTools(position=view?.state.selection.main.head){
 if(!view||isComposing(view)||view.state.readOnly)return;
 const owner=view,doc=view.state.doc,before=doc.toString();
 let model;
 try{model=cellModel(before,position);}catch(error){showNotice(error.message);return;}
 if(!model){showNotice('请右键点按单元格，或在单元格上按 ⇧F10 打开表格菜单。');return;}
 const actions=[['在当前行下方插入一行','row'],['在右侧添加一列','column'],['当前列左对齐','left'],['当前列居中','center'],['当前列右对齐','right']];
 const target=tableColumnLabel(model),scope=owner.state.selection.main.empty?target:target+' · 以选区光标所在列为准';
 utilityPanel.open({title:'表格工具',placeholder:'插入行列，或调整光标所在列的对齐…',
  search:query=>actions.filter(([title])=>title.includes(query)).map(([title,operation],i)=>({title,operation,detail:['row','column'].includes(operation)?'⌘Z 撤销':scope+' · ⌘Z 撤销'})),
  choose:item=>{if(owner!==view||view.state.doc!==doc||isComposing(view)||view.state.readOnly)return;try{
   const changes=tableOperation(before,position,item.operation,model.column);
   if(changes)view.dispatch({changes,annotations:isolateHistory.of('full')});view.focus();
  }catch(error){showNotice(error.message);}}
 });
}
async function compareDisk(){
 if(!view||isComposing(view)||mediaBusy)return;const owner=view,before=currentRaw(),expectedRevision=revision;stashTab();clearTimeout(autosaveTimer);clearTimeout(draftTimer);
 const valid=()=>view===owner&&currentRaw()===before&&revision===expectedRevision&&!isComposing(view)&&!view.state.readOnly;
 try{
  let result=await requestUtility('compareDisk',{raw:before,revision:expectedRevision});
  if(view!==owner||currentRaw()!==before||revision!==expectedRevision||isComposing(view)){showNotice('文稿已变化，请重新比较。');return;}
  if(!result.snapshot&&!view.state.readOnly){comparison.open({title:'比较磁盘版本',rightLabel:'磁盘内容',left:before,right:result.raw,note:'只读比较，正文保持原样。'});return;}
  try{
  if(view.state.readOnly){
   conflictMerge.open({name:filename,current:before,disk:result.raw,readOnly:true});
   return;
  }
  conflictMerge.open({name:filename,current:before,disk:result.raw,refresh:async()=>{if(!valid())throw new Error('文稿已变化，请关闭后重新比较。');result=await requestUtility('compareDisk',{raw:before,revision:expectedRevision});return result.raw;},apply:async raw=>{
   if(!valid())throw new Error('文稿已变化，未应用合并。');const authorization=await requestUtility('validateMerge',{snapshot:result.snapshot,raw:before,revision:expectedRevision});
   if(!valid())throw new Error('文稿已变化，未应用合并。');const metadata=decodeSource(raw),changes=mergeTextChanges(view.state.doc.toString(),metadata.text);
   view.dispatch({changes,effects:[restoreEols.of(metadata),setMergeAuthorization.of(authorization.mergeToken)],annotations:isolateHistory.of('full'),filter:false,userEvent:'input.merge'});
   send('syncTab',{raw:currentRaw(),revision,dirty:true,position:sessionPosition()});
  }});}catch(error){comparison.open({title:'比较磁盘版本',rightLabel:'磁盘内容',left:before,right:result.raw,note:error.message});}
 }catch(error){showNotice(error.message);}finally{if(!conflictMerge.isOpen()&&view===owner)scheduleSave();}
}
function restoreRaw(raw){if(!view||isComposing(view)||view.state.readOnly)return;const metadata=decodeSource(raw);view.dispatch({changes:{from:0,to:view.state.doc.length,insert:metadata.text},effects:restoreEols.of(metadata),selection:{anchor:0},annotations:isolateHistory.of('full')});view.focus();}
async function showVersions(){
 if(!view||isComposing(view)||mediaBusy)return;
 const owner=view;
 try{
  const data=await requestUtility('versions');
  if(owner!==view)return;
  utilityPanel.open({
   title:'版本历史',placeholder:'搜索保存时间…',
   search:query=>{
    const items=data.items.map(item=>({...item,title:new Date(item.date).toLocaleString(),detail:(item.bytes/1024).toFixed(1)+' KB · 保存前快照'}))
     .filter(item=>item.title.includes(query));
    return {items,message:items.length?'保留最近 30 个版本；单文稿最多 40 MB。':'暂无版本。文稿发生保存变更时，会先保留原来的内容。'};
   },
   choose:async item=>{
    const before=currentRaw(),expectedRevision=revision;
    const valid=()=>view===owner&&revision===expectedRevision&&currentRaw()===before&&!isComposing(view);
    try{
     const result=await requestUtility('versions',{operation:'read',version:item.id,token:data.token});
     if(!valid()){showNotice('文稿已变化，请重新选择版本。');return;}
     const restore=view.state.readOnly?undefined:()=>{
      if(valid())restoreRaw(result.raw);
      else if(view===owner)showNotice('文稿已变化，请重新选择版本。');
     };
     const saveCopy=native&&restore?async()=>{
      if(!valid())throw new Error('文稿已变化，请重新选择版本。');
      stashTab();
      const copy=await requestUtility('copyBeforeVersionRestore',{raw:before,revision:expectedRevision,token:data.token});
      if(copy.cancelled)return false;
      if(!valid())throw new Error('当前稿副本已保存，文稿已变化，请重新选择版本。');
      return true;
     }:undefined;
     comparison.open({title:'版本预览',left:before,right:result.raw,note:item.title+(restore?' · 恢复后可用 ⌘Z 撤销':''),restore,saveCopy});
    }catch(error){if(view===owner)showNotice(error.message);}
   }
  });
 }catch(error){if(view===owner)showNotice(error.message);}
}
const transferableImage=file=>/\.(png|jpe?g|gif|webp|avif|svg|heic)$/i.test(file.name)||/^image\/(png|jpeg|gif|webp|avif|svg\+xml|heic)$/.test(file.type);
async function importTransfer(files){if(!view||isComposing(view)||view.state.readOnly)return;if(!hasPath){showNotice('请先保存文稿，再粘贴或拖入图片。');return;}if(!files.length||files.length>10||files.reduce((n,f)=>n+f.size,0)>20*1024*1024){showNotice('每次最多导入 10 张图片，总计不超过 20 MB。');return;}const id='image-'+(++utilitySerial),owner=view;pendingImages.set(id,{view,revision,selection:{from:view.state.selection.main.from,to:view.state.selection.main.to}});try{const items=await Promise.all(files.map(async file=>{const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));const ext={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp','image/avif':'avif','image/svg+xml':'svg','image/heic':'heic'}[file.type]||'png';return {name:/\.(png|jpe?g|gif|webp|avif|svg|heic)$/i.test(file.name)?file.name:'粘贴图片.'+ext,data:btoa(binary)};}));if(owner!==view){pendingImages.delete(id);return;}if(isComposing(view))deferredTransfers.push({id,items,owner});else send('importImageData',{id,items});}catch(error){pendingImages.delete(id);showNotice('图片读取未完成：'+error.message);}}
const imageTransfers=EditorView.domEventHandlers({paste(event){const files=[...(event.clipboardData?.files||[])].filter(transferableImage);if(!files.length)return false;event.preventDefault();importTransfer(files);return true;},dragover(event){if(event.dataTransfer?.types.includes('Files')){event.preventDefault();return true;}return false;},drop(event){const files=[...(event.dataTransfer?.files||[])];if(!files.length)return false;event.preventDefault();if(!files.every(transferableImage)){showNotice('这里只接收图片；Markdown 文稿请通过打开命令载入。');return true;}importTransfer(files);return true;}});
function insertLocalImage(){if(!view||isComposing(view)||view.state.readOnly)return;const id='image-'+(++utilitySerial);pendingImages.set(id,{view,revision,selection:{from:view.state.selection.main.from,to:view.state.selection.main.to}});send('importLocalImage',{id});}
const deferredAttachments=[];
function applyAttachment(item){const {owner,doc,range,result}=item;if(owner!==view||view.state.doc!==doc||view.state.readOnly){showNotice('正文已变化，未自动插入附件链接。路径：'+result.reference);return;}if(isComposing(view)){deferredAttachments.push(item);return;}const text=attachmentMarkdown(result.name,result.reference);view.dispatch({changes:{from:range.from,to:range.to,insert:text},selection:{anchor:range.from+text.length},annotations:isolateHistory.of('full')});view.focus();}
function flushAttachments(){while(deferredAttachments.length&&!isComposing(view))applyAttachment(deferredAttachments.shift());}
async function importAttachment(){if(!view||isComposing(view)||view.state.readOnly||mediaBusy)return;if(!hasPath){showNotice('请先保存文稿，再插入附件。');return;}const owner=view,doc=view.state.doc,range={from:view.state.selection.main.from,to:view.state.selection.main.to};try{const result=await requestUtility('importAttachment');if(!result.cancelled)applyAttachment({owner,doc,range,result});}catch(error){showNotice(error.message);}}
function imageImported(payload){const request=pendingImages.get(payload.id);if(!request)return;if(isComposing(view)||visualEditor.isOpen()){deferredImages.push(payload);return;}pendingImages.delete(payload.id);if(request.view!==view)return;if(payload.cancelled)return;if(payload.error){showNotice(payload.error);return;}if(revision!==request.revision||view.state.readOnly){showNotice('图片已复制，正文发生变化，未自动插入。路径：'+(payload.images||[payload]).map(image=>image.reference).join('、'));return;}const line=view.state.doc.lineAt(request.selection.from);
 const prefix=line.text.match(/^(?:[ \t]*>[ \t]?)+/)?.[0];
 const inQuote=prefix&&request.selection.from>=line.from+prefix.length&&syntaxTree(view.state).resolveInner(line.from+prefix.lastIndexOf('>'),1).name==='QuoteMark';
 const separator=inQuote?'\n'+prefix.trimEnd()+'\n'+prefix:'\n\n';
 const source=(payload.images||[payload]).map(image=>imageMarkdown(image.name,image.reference)).join(separator);view.dispatch({changes:{...request.selection,insert:source},selection:{anchor:request.selection.from+source.length},annotations:isolateHistory.of('full')});view.focus();}
function flushImages(){while(deferredTransfers.length&&!isComposing(view)&&!visualEditor.isOpen()){const request=deferredTransfers.shift();if(request.owner===view)send('importImageData',{id:request.id,items:request.items});else pendingImages.delete(request.id);}while(deferredImages.length&&!isComposing(view)&&!visualEditor.isOpen())imageImported(deferredImages.shift());}
function showGoTo(selectLine=false){
 if(!view)return;
 const owner=view,position=owner.state.selection.main.head,current=owner.state.doc.lineAt(position);
 utilityPanel.open({title:selectLine?'跳转并选中整行':'跳转行列',placeholder:'行号，或 行号:列号',
  value:selectLine?String(current.number):current.number+':'+(position-current.from+1),
  search:query=>{
   const doc=owner.state.doc,location=parseLocation(query,{length:doc.lines,at:index=>doc.line(index+1).length});
   if(!location)return {items:[],message:'请输入正整数行号，或“行号:列号”。'};
   const jump={title:`第 ${location.line} 行 · 第 ${location.column} 列`,detail:`共 ${doc.lines} 行 · 超出范围时定位到边界`,...location};
   const whole={title:selectLine?`跳转并选中第 ${location.line} 行`:'跳转并选中整行',...location,whole:true};
   return selectLine?[whole]:[jump,whole];
  },
  choose:item=>{
   if(owner!==view||isComposing(view))return;
   if(item.whole){
    const {from,to}=owner.state.doc.line(Math.min(item.line,owner.state.doc.lines));
    owner.dispatch({selection:{anchor:from,head:to},scrollIntoView:true});
    restoreEditorFocus(owner);
   }else navigateLine(item.line,item.column);
  }
 });
}
function navigateLine(line,column=1,length=0){if(!view||isComposing(view))return;const target=view.state.doc.line(Math.max(1,Math.min(view.state.doc.lines,Number(line)||1))),position=target.from+Math.max(0,Math.min(target.length,(Number(column)||1)-1)),head=Math.min(target.to,position+Math.max(0,Number(length)||0));view.dispatch({selection:{anchor:position,head},effects:[...revealPosition(view.state,position),...revealPosition(view.state,head)],scrollIntoView:true});view.focus();}
function showWorkspaceSearch(){workspaceSearch.open();}
function applyInterfaceZoom(){
  const scale=settings.interfaceZoom/100;
  if(native)send('interfaceZoom',{scale});
  else{
   document.documentElement.style.zoom=String(scale);
   fitToolbar();
  }
}
function changeInterfaceZoom(direction){
  if(isComposing(view)||mediaBusy||closingBatch||visualEditor.isOpen())return;
  const index=zoomSteps.indexOf(settings.interfaceZoom);
  settings.interfaceZoom=direction===0?100:zoomSteps[Math.max(0,Math.min(zoomSteps.length-1,index+direction))];
  persistSettings();
  applyInterfaceZoom();
}
const composingFields=new WeakSet();
document.addEventListener('compositionstart',event=>{composingFields.add(event.target);},true);
document.addEventListener('compositionend',event=>{composingFields.delete(event.target);},true);

function pasteField(){
 const target=document.activeElement;
 return target?.matches('input,textarea')&&typeof target.selectionStart==='number'&&!target.disabled&&!target.readOnly?target:null;
}
async function pasteMatchingStyle(){
 if(!view||isComposing(view)||closingBatch)return;
 const field=pasteField(),owner=view,before=owner.state;
 if(field?composingFields.has(field):owner.state.readOnly||mediaBusy||!!document.querySelector('dialog[open]'))return;
 const input=field&&{value:field.value,from:field.selectionStart,to:field.selectionEnd};
 try{
  const text=native?(await requestUtility('readPlainClipboard')).text:await navigator.clipboard.readText();
  if(!text||owner!==view||isComposing(owner))return;
  if(field){
   if(pasteField()!==field||composingFields.has(field)||field.value!==input.value||
      field.selectionStart!==input.from||field.selectionEnd!==input.to)return;
   document.execCommand('insertText',false,text);
   return;
  }
  if(owner.state.doc!==before.doc||!owner.state.selection.eq(before.selection)||
     owner.state.readOnly||mediaBusy||document.querySelector('dialog[open]')||pasteField())return;
  owner.dispatch(owner.state.replaceSelection(owner.state.toText(text)),{userEvent:'input.paste',scrollIntoView:true});
  restoreEditorFocus(owner);
 }catch(error){if(owner===view)showNotice(error.message);}
}
async function copyCurrentLine(){
 if(!view||isComposing(view)||mediaBusy||closingBatch)return;
 const owner=view,text=currentLinesText(owner.state,owner.state.field(sourceField));
 try{
  if(native)await requestUtility('copyDocumentText',{text});
  else await navigator.clipboard.writeText(text);
 }catch(error){if(owner===view)showNotice(error.message);}
}
function moveSelectedLines(direction,owner=view){
 if(!owner||owner!==view||isComposing(owner)||mediaBusy||closingBatch)return false;
 const transaction=moveLines(owner.state,owner.state.field(sourceField),direction);
 if(!transaction)return false;
 owner.dispatch(transaction);
 restoreEditorFocus(owner);
 return true;
}
function duplicateSelectedLines(direction,owner=view){
 if(!owner||owner!==view||isComposing(owner)||mediaBusy||closingBatch)return false;
 const transaction=duplicateLines(owner.state,owner.state.field(sourceField),direction);
 if(!transaction)return false;
 owner.dispatch(transaction);
 restoreEditorFocus(owner);
 return true;
}
function goToLineBoundary(owner,end,extend=false){
 if(isComposing(owner)||mediaBusy||closingBatch)return false;
 owner.dispatch({selection:logicalLineBoundary(owner.state,end,extend),scrollIntoView:true,userEvent:'select.keyboard'});
 return true;
}
let editorFeedbackTimer;
function editorFeedback(text){
 clearTimeout(editorFeedbackTimer);
 $('editor-edit-status').textContent=text;
 editorFeedbackTimer=setTimeout(()=>{$('editor-edit-status').textContent='';},2800);
}
function shiftIndent(owner,less){
 if(owner!==view||isComposing(owner)||mediaBusy||closingBatch)return false;
 const run=less?indentWithTab.shift:indentWithTab.run;
 return run({state:owner.state,dispatch:transaction=>{
  const ranges=[];
  transaction.changes.iterChanges(from=>{
   const number=transaction.startState.doc.lineAt(from).number,previous=ranges.at(-1);
   if(previous?.[1]===number-1)previous[1]=number;
   else if(previous?.[1]!==number)ranges.push([number,number]);
  });
  owner.dispatch(transaction);
  const label=ranges.slice(0,4).map(([first,last])=>first===last?String(first):`${first}–${last}`).join('、');
  if(label)editorFeedback(`${less?'减少':'增加'}缩进 · 第 ${label} 行${ranges.length>4?`等 ${ranges.length} 段`:''}`);
 }});
}
function renumberOrderedList(){
 const result=orderedListNumbering(view.state);
 if(result.error){showNotice(result.error);return;}
 if(!result.changes.length){editorFeedback(result.lists?'有序列表编号已连续':'光标或选区内没有有序列表');return;}
 view.dispatch({changes:result.changes,annotations:isolateHistory.of('full'),userEvent:'input.renumber'});
 editorFeedback(`已更新 ${result.changedLists} 处有序列表的编号`);
}
async function copySelectionMarkdown(){
 if(!view||isComposing(view)||mediaBusy||closingBatch)return;
 const owner=view,text=selectedMarkdown(owner.state,owner.state.field(sourceField));
 if(!text)return;
 try{
  if(native)await requestUtility('copyDocumentText',{text});
  else await navigator.clipboard.writeText(text);
  if(view===owner)editorFeedback('已复制 Markdown 选区');
 }catch(error){if(view===owner)showNotice(error.message);}
}
let lastContext='';
function publishEditorContext(){
 const field=document.activeElement;
 const editor=!!view?.contentDOM.contains(field)&&!field.matches('input,textarea');
 const markdown=editor&&view.state.selection.ranges.some(range=>!range.empty);
 const context=`${activeTabID}:${editor}:${markdown}`;
 if(context===lastContext)return;
 lastContext=context;
 send('shortcutContext',{editor,markdown});
}
function runLineEdit(command){
 const transaction=editWholeLines(view.state,command);
 if(transaction){view.dispatch(transaction);restoreEditorFocus(view);}
}
const commandHandlers={...Object.fromEntries(lineCommands.map(id=>[id,()=>runLineEdit(id)])),renumberOrderedList,copySelectionMarkdown,pasteMatchingStyle,copyCurrentLine,duplicateLinesUp:()=>duplicateSelectedLines(-1),duplicateLinesDown:()=>duplicateSelectedLines(1),goToLineSelection:()=>showGoTo(true),moveSelectedLinesUp:()=>moveSelectedLines(-1),moveSelectedLinesDown:()=>moveSelectedLines(1),quickOpen:showQuickOpen,open:()=>send('open'),new:()=>send('new'),openFolder:()=>send('openFolder'),save:()=>save(),saveAs:()=>save(true),reveal:()=>send('revealCurrent'),resources:()=>resourceManager.open(),attachment:importAttachment,find:()=>openSearchPanel(view),workspaceSearch:showWorkspaceSearch,workspaceReplace:()=>workspaceSearch.openReplacement(),undoWorkspaceReplace:()=>workspaceReplacement.open(workspaceSearch.options(),'',true),source:()=>setMode(!sourceMode),sidebar:toggleSidebar,outline:()=>floatingOutline.open(),foldSection:()=>floatingOutline.sectionAction('fold'),copyHeadingLink:()=>floatingOutline.sectionAction('copy'),appearance:()=>setAppearance(true),zoomIn:()=>changeInterfaceZoom(1),zoomOut:()=>changeInterfaceZoom(-1),zoomReset:()=>changeInterfaceZoom(0),focus:toggleFocus,reading:()=>setReading(!reading),statistics:()=>documentStats.open(),preferences:()=>preferences.open(),...Object.fromEntries(['saving','editing','shortcuts','export'].map(category=>['settings.'+category,()=>preferences.open(category)])),openLink:()=>openLink(),back:()=>navigateHistory('back'),forward:()=>navigateHistory('forward'),goTo:()=>showGoTo(),previousTab:()=>cycleTab(-1),nextTab:()=>cycleTab(1),reopen:reopenClosedTab,closeTab,versions:showVersions,compareDisk,undo:()=>undo(view),redo:()=>redo(view),tableTools:()=>showTableTools(),cell:()=>visualEditor.cell(view.state.selection.main.head),imageSettings:()=>visualEditor.image(view.state.selection.main.head),imageImport:insertLocalImage,toggleTask:()=>toggleCurrentTask(view),export:()=>exportPanel.open(),exportPDF:()=>exportDocument('pdf'),exportHTML:()=>exportDocument('html'),help:showHelp,commands:showCommands,...Object.fromEntries(shortcuts.map(item=>['format.'+item.action,()=>format(item.action)]))};
function commandContext(){return {hasSelection:!!view?.state.selection.ranges.some(range=>!range.empty),readOnly:!!view?.state.readOnly,hasPath,canReopen:canReopenClosedTabs,exporting:!!exportJob};}
function availableCommands(){const context=commandContext();return commandCatalog.map(command=>({...command,shortcut:commandShortcuts(command.id),disabledReason:commandUnavailable(command,context),...(command.id==='reading'&&reading?{title:'退出只读阅读模式'}:{})}));}
function runCommand(id){if(!view||isComposing(view)||mediaBusy||closingBatch)return;const command=commandCatalog.find(item=>item.id===id);if(!command)return;const reason=commandUnavailable(command,commandContext());if(reason){showNotice(reason);return;}if(id!=='commands'){const at=recentCommands.indexOf(id);if(at>=0)recentCommands.splice(at,1);recentCommands.unshift(id);recentCommands.splice(8);}return commandHandlers[id]?.();}
function showCommands(query=''){if(typeof query!=='string')query='';if(helpGuide.isOpen()&&!helpGuide.close())return;utilityPanel.open({title:'命令面板',value:query,placeholder:'搜索操作，如“粗体”“批量替换”“cmd shift f”…',commandMode:true,debounce:40,search:query=>{const items=searchCommands(query,{recent:recentCommands,context:commandContext()});return {items,message:items.length?'':'没有匹配操作，试试名称、英文、拼音缩写或快捷键。'};},unavailable:item=>commandUnavailable(item,commandContext()),choose:item=>runCommand(item.id),help:query=>showHelp(query)});}
function showHelp(query=''){if(typeof query!=='string')query='';if(utilityPanel.isOpen()&&!utilityPanel.close())return;helpGuide.open(query);}

function commandShortcuts(id){
 const item=keybindingSettings.bindings().find(item=>item.id===id),labels=item?.effectiveBindings.map(formatBinding)||[];
 const lineKey={moveSelectedLinesUp:'⌥↑',moveSelectedLinesDown:'⌥↓',duplicateLinesUp:'⌥⇧↑',duplicateLinesDown:'⌥⇧↓'}[id];
 if(lineKey)labels.push(lineKey);
 return labels.join(' · ');
}
function rewriteShortcutHints(text){const replacements=keybindingSettings.definitions.filter(item=>item.defaultBinding).map(item=>[formatBinding(item.defaultBinding),keybindingSettings.label(item.id)||`「${item.title}」`]).sort((a,b)=>b[0].length-a[0].length);const escaped=replacements.map(([from])=>from.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));if(!escaped.length)return text;const values=new Map(replacements);return text.replace(new RegExp(escaped.join('|'),'g'),value=>values.get(value));}
function applyKeybindings(){
 searchCommands=createCommandSearch(commandCatalog.map(command=>({...command,shortcut:commandShortcuts(command.id)})));
 const ids={'live-mode':'source','new-file':'new','open-file':'open','commands-toggle':'commands','find-toggle':'find','reading-toggle':'reading','source-mode':'source','sidebar-toggle':'sidebar','focus-toggle':'focus','navigate-back':'back','navigate-forward':'forward','position':'goTo'};
 for(const [element,id] of Object.entries(ids)){const node=$(element);if(!node)continue;node.dataset.shortcutTitle||=node.getAttribute('aria-label')||node.title.split(' · ')[0]||node.firstChild.textContent.trim().replace(/^＋ /,'');const key=keybindingSettings.label(id);node.title=node.dataset.shortcutTitle+(key?' · '+key:'');
  const binding=keybindingSettings.bindings().find(item=>item.id===id)?.binding;
  if(binding)node.setAttribute('aria-keyshortcuts',binding.replace(/^Mod-/,'Meta-').replace(/-(?!$)/g,'+'));
  else node.removeAttribute('aria-keyshortcuts');
 }
 for(const [selector,id] of [['#new-file kbd','new'],['#open-file kbd','open'],['[data-open-folder] kbd','openFolder']])document.querySelectorAll(selector).forEach(node=>node.textContent=keybindingSettings.label(id));
 document.querySelectorAll('[data-open-folder]').forEach(node=>{node.title='打开文件夹'+(keybindingSettings.label('openFolder')?' · '+keybindingSettings.label('openFolder'):'');});
 renderSaveStatus();shortcutHints.refresh?.();utilityPanel.refresh();
}
function shortcutEligible(id){
 if(!view||isComposing(view)||keybindingSettings.isRecording())return false;
 if(lineCommands.includes(id)&&document.activeElement!==view.contentDOM)return false;
 if(id==='pasteMatchingStyle'&&pasteField())return !composingFields.has(pasteField());
 if(['undo','redo','closeTab'].includes(id)||Object.hasOwn(zoomDirections,id))return true;
 if(mediaBusy||closingBatch||visualEditor.isOpen())return false;
 const modal=document.querySelector('dialog[open]');if(modal)return (['commands','help'].includes(id)&&(utilityPanel.isOpen()||helpGuide.isOpen()))||(id==='workspaceSearch'&&workspaceSearch.isOpen());
 const target=document.activeElement,external=target?.matches('input,textarea,select');
 return !external||!commandCatalog.find(item=>item.id===id)?.editable;
}
function dispatchShortcutCommand(id){if(!shortcutEligible(id))return;if(id==='pasteMatchingStyle'&&pasteField()){pasteMatchingStyle();return;}if(['undo','redo','closeTab'].includes(id)){window.mokune.receive({type:'action',action:id});return;}runCommand(id);}
function dispatchKeybinding(event){
 finishCommitBeforeKey(view,event);
 if(event.isComposing||event.keyCode===229||isComposing(view)){
  // Leave candidate editing keys to the input method.
  if(event.target===view?.contentDOM&&
    (['Backspace','Delete'].includes(event.key)||(event.altKey&&['ArrowLeft','ArrowRight'].includes(event.key))||(event.metaKey&&['KeyD','KeyL','KeyU'].includes(event.code))))event.stopPropagation();
  return;
 }
 if(keybindingSettings.isRecording())return;
 const binding=bindingFromEvent(event);if(!binding)return;const item=keybindingSettings.bindings().find(item=>item.effectiveBindings.includes(binding));
 if(item){if(!shortcutEligible(item.id))return;event.preventDefault();event.stopPropagation();dispatchShortcutCommand(item.id);return;}
 if(view?.dom.contains(event.target)&&keybindingSettings.definitions.some(item=>item.defaultBinding===binding)){event.preventDefault();event.stopPropagation();}
}
const fieldHistories=new WeakMap();
document.addEventListener('focusin',()=>{const field=document.activeElement;if(field?.matches('input[type=search],input[type=text],input:not([type]),textarea')&&!field.closest('#utility-panel,#help-guide,#preferences')&&!fieldHistories.has(field))fieldHistories.set(field,createInputHistory(field));publishEditorContext();});
let auxiliaryGeneration=0,auxiliaryTimer;
document.addEventListener('compositionstart',event=>{if(event.target.closest?.('#workspace-search')){auxiliaryGeneration++;clearTimeout(auxiliaryTimer);auxiliaryComposing=true;sendCompositionState();}},true);
document.addEventListener('compositionend',event=>{if(!event.target.closest?.('#workspace-search'))return;const epoch=auxiliaryGeneration;clearTimeout(auxiliaryTimer);auxiliaryTimer=setTimeout(()=>{if(epoch!==auxiliaryGeneration)return;auxiliaryComposing=false;sendCompositionState();workspaceSearch.flush();spelling.refresh();},40);},true);

let exportJob=null,exportSequence=0,exportPathAvailable=false;
const exportPanel=createExportPanel({getView:()=>view,isComposing,getSettings:()=>settings,getName:()=>filename,
 hasChanges:()=>!hasPath||conflicted||currentRaw()!==savedRaw,isBusy:()=>!!exportJob&&!exportJob.preview,native,
 onPreview:(layout,page,text)=>exportDocument('pdf',layout,page,text),
 onPage:page=>{if(exportJob?.preview)send('pdfPreviewPage',{exportID:exportJob.id,page});},
 cancelPreview:()=>{
  if(!exportJob?.preview)return;
  send('cancelExport',{exportID:exportJob.id});finishExport(exportJob,'');
 },
 onExport:(format,layout,{reuse,printing,pages,text})=>{
  Object.assign(settings,{exportPaper:layout.paper,exportOrientation:layout.orientation,exportMargin:layout.margin,exportScale:layout.scale,exportLightPrint:layout.light,exportRunningMarks:layout.running});
  persistSettings();
  if(!reuse){exportDocument(format,layout,0,text);return;}
  if(!exportJob?.preview)return;
  exportJob.preview=false;exportJob.printing=printing;
  exportStatus(printing?'正在打开打印面板…':'请选择保存位置…');
  send('writeExport',{exportID:exportJob.id,format,print:printing,pages});
 }});
const exportRequests=new Map();
function exportStatus(message){
  $('export-status').textContent=message;
  $('export-status').title=message;
  const showPath=native&&!exportJob&&exportPathAvailable;
  $('reveal-export').hidden=!showPath;
  $('copy-export-path').hidden=!showPath;
  $('cancel-export').hidden=!exportJob;
  workspaceSearch.setExportProgress(message,!!exportJob,$('cancel-export').disabled);
}
$('reveal-export').onclick=()=>send('revealExport');
$('copy-export-path').onclick=async()=>{
 if(exportJob||!exportPathAvailable||isComposing(view))return;
 try{await requestUtility('copyExportPath');if(!exportJob)exportStatus('已复制导出路径');}
 catch(error){if(exportPathAvailable&&!exportJob)showNotice(error.message);}
};
$('cancel-export').onclick=()=>{
 if(!exportJob||isComposing(view))return;
 if(native){$('cancel-export').disabled=true;exportStatus('正在取消导出…');send('cancelExport',{exportID:exportJob.id});}
 else finishExport(exportJob,'已取消导出');
};
function finishExport(job,message,canReveal=exportPathAvailable){
 if(exportJob!==job)return;
 exportJob=null;job.controller.abort();releaseScientificScope(job.scope);
 if(job.preview)return;
 exportPathAvailable=canReveal;
 $('cancel-export').disabled=false;utilityPanel.refresh();exportStatus(message);
}
function resolveExportImages(job,images,imageBase){
  if(!images.length)return Promise.resolve([]);
  if(!native)return Promise.reject(new Error('请使用 Mac 应用导出含图片的文稿。'));
  const id='export-assets-'+(++exportSequence),signal=job.controller.signal;
  return new Promise((resolve,reject)=>{
    const settle=(value,error=false)=>{
      clearTimeout(timer);signal.removeEventListener('abort',abort);exportRequests.delete(id);
      if(error)reject(value);else resolve(value);
    };
    const abort=()=>settle(new Error('已取消导出。'),true);
    const timer=setTimeout(()=>settle(new Error('图片准备超时，请重试。'),true),90000);
    if(signal.aborted){abort();return;}
    signal.addEventListener('abort',abort,{once:true});
    exportRequests.set(id,settle);send('exportImages',{id,exportID:job.id,images,imageBase});
  });
}
async function exportDocument(format,layout=exportLayout(settings),previewPage=0,text=null) {
  if(!view||exportJob||isComposing(view)||visualEditor.isOpen())return;
  if(!native&&format==='pdf'){showNotice('PDF 导出请使用 Mac 应用；浏览器预览可导出 HTML。');return;}
  const job={id:'export-'+(++exportSequence),controller:new AbortController(),scope:createScientificScope(),preview:previewPage>0};exportJob=job;
  const snapshot={text:text??view.state.doc.toString(),name:filename,format,theme:readingTheme(),fontSize:settings.fontSize,width:settings.width,layout,softWrap:format==='html'?settings.softWrap:true,...previewAssets(view.state)};
  if(native)send('exportStatus',{busy:true,exportID:job.id,preview:job.preview});
  if(!job.preview){utilityPanel.refresh();exportStatus('正在准备导出…');}
  async function waitForInput(){while(exportJob===job&&(isComposing(view)||visualEditor.isOpen()))await new Promise(resolve=>setTimeout(resolve,60));}
  try {
    const engine=await loadExportEngine();if(exportJob!==job)return;
    const html=await engine.build(snapshot,{renderScientific:(kind,source,display,colors)=>renderScientific(kind,source,display,colors,job.scope),resolveImages:(images,base)=>resolveExportImages(job,images,base),highlightCode},{signal:job.controller.signal});
    await waitForInput();if(exportJob!==job)return;
    if(job.preview){send('preparePDFPreview',{exportID:job.id,html,page:previewPage});}
    else if(native){exportStatus('请选择导出位置…');send('writeExport',{exportID:job.id,format,html,name:snapshot.name});}
    else {
      const blob=new Blob([html],{type:'text/html;charset=utf-8'}),a=document.createElement('a');
      a.href=URL.createObjectURL(blob);a.download=snapshot.name.replace(/\.(md|markdown|txt)$/i,'')+'.html';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);finishExport(job,'HTML 已导出');
    }
  }catch(error){
    await waitForInput();if(exportJob!==job)return;
    const message=String(error.message||error);
    if(native)send('exportFailure',{exportID:job.id,message});else finishExport(job,'导出未完成 · '+message);
  }finally{releaseScientificScope(job.scope);}
}
const systemDark=matchMedia('(prefers-color-scheme: dark)');
const welcome=`# 让思绪，安静落在纸上。\n\n一份 Markdown，一处不被打扰的空间。\n\n写作的时候，我们需要的或许很少：舒服的排版，顺手的编辑，以及一个始终可靠的保存按钮。让工具退后一步，让表达自然发生。\n\n> 好的工具，把复杂留给自己，把简单留给写作者。\n\n## 从一段文字开始\n\n用熟悉的 Markdown 记录想法。标题、引用和列表随输入自然呈现；需要查看标记时，回到当前行就好。\n\n- 保持 **原始文本**，不悄悄整理你的空行与缩进。\n- 照顾中文输入，让光标留在它应该在的位置。\n- 在明暗之间，找到适合自己的阅读节奏。\n\n## 也给代码，一点清晰的层次\n\n\`\`\`rust\n// 安全保存：保留原文中的每个字符\npub fn save_document(path: &Path, source: &str) -> Result<()> {\n    let revision = 42;\n    atomic_write(path, source.as_bytes())?;\n    println!("已保存版本 {}", revision);\n    Ok(())\n}\n\`\`\`\n\n## 留一点空间，给下一句话\n\n按 ⌘O 打开本地文稿，按 ⌘S 保存。右上角可以切换源码、选择主题，或者进入专注模式。\n\n即时排版保留标记的占位，避免中文输入时文字跳动。表格、图片、公式与 Mermaid 支持即时预览，原始 Markdown 始终保留。\n`;

function send(command,payload={}) {
  if(native&&command==='workspaceMutation'&&['move','rename'].includes(payload.operation)){stashTab();}
  if(activeTabID&&!Object.hasOwn(payload,'tabID'))payload={tabID:activeTabID,...payload};
  if(native) window.webkit.messageHandlers.mokune.postMessage({command,...payload});
  else browserCommand(command,payload);
}
let sessionPositionTimer;const pendingLinkMaintenance=[];
function flushLinkMaintenance(){if(!isComposing(view)&&!mediaBusy&&!visualEditor.isOpen())for(const payload of pendingLinkMaintenance.splice(0))applyLinkMaintenance(payload);}
function applyLinkMaintenance(payload){
 if(isComposing(view)||mediaBusy||visualEditor.isOpen()){pendingLinkMaintenance.push(payload);return;}
 for(const tab of payload.tabs){
  const active=tab.tabID===activeTabID,retained=tabStates.get(tab.tabID),state=active?view.state:retained?.state;
  // Tabs not visited since restart use the already updated native snapshot on first activation.
  if(!state)continue;
  const text=state.doc.toString(),result=maintainLinks(text,tab.path,payload.source,payload.destination);
  if(!result.changes.length)continue;
  const transaction={changes:result.changes,filter:false,annotations:isolateHistory.of('full')};
  if(active){const owner=view,top=owner.scrollDOM.scrollTop,left=owner.scrollDOM.scrollLeft;view.dispatch(transaction);const updated=owner.state;requestAnimationFrame(()=>{if(view===owner&&view.state===updated&&!isComposing(view)){owner.scrollDOM.scrollTop=top;owner.scrollDOM.scrollLeft=left;}});send('syncTab',{raw:currentRaw(),revision,dirty:currentRaw()!==savedRaw||conflicted,position:sessionPosition()});}
  else{retained.state=state.update(transaction).state;retained.revision++;const raw=encodeSource(retained.state.doc.toString(),retained.state.field(retained.sourceField));send('syncTab',{tabID:tab.tabID,raw,revision:retained.revision,dirty:raw!==retained.savedRaw||retained.conflicted});}
 }
}
function applyReplacementUpdates(updates){
 const staged=[];
 for(const item of updates){const active=item.tabID===activeTabID,retained=tabStates.get(item.tabID),state=active?view.state:retained?.state,field=active?sourceField:retained?.sourceField;if(!state)continue;
  if(encodeSource(state.doc.toString(),state.field(field))!==item.before||state.readOnly)throw new Error('编辑状态已变化，请检查替换结果并从版本历史恢复。');
  const metadata=decodeSource(item.after),transaction=state.update({changes:item.changes,effects:[restoreEols.of(metadata),setMergeAuthorization.of(null)],annotations:isolateHistory.of('full'),filter:false,userEvent:'input.workspaceReplace'});
  if(encodeSource(transaction.state.doc.toString(),transaction.state.field(field))!==item.after)throw new Error('替换结果校验失败，替换前版本已保留。');staged.push({item,active,retained,transaction});
 }
 for(const {item,active,retained,transaction} of staged){
  if(active){savedRaw=item.savedRaw;conflicted=false;$('notice').hidden=true;view.dispatch(transaction);send('syncTab',{raw:currentRaw(),revision,dirty:currentRaw()!==savedRaw,position:sessionPosition()});}
  else{retained.savedRaw=item.savedRaw;retained.conflicted=false;retained.noticeVisible=false;retained.state=transaction.state;retained.revision=item.revision;send('syncTab',{tabID:item.tabID,raw:item.after,revision:item.revision,dirty:item.after!==item.savedRaw});}
 }
 clearTimeout(autosaveTimer);clearTimeout(draftTimer);
}
function planWorkspaceMove(payload){
 if(isComposing(view)||mediaBusy||visualEditor.isOpen()){send('workspaceMoveCommit',{id:payload.id,error:'请先完成当前输入或图片操作，再移动文件。'});return;}
 try{
  const updates=[];
  for(const doc of payload.documents){const result=maintainLinks(doc.raw,doc.path,payload.source,payload.destination);if(result.changes.length)updates.push({path:doc.path,raw:result.raw,changes:maintainLinks(decodeSource(doc.raw).text,doc.path,payload.source,payload.destination).changes});}
  send('workspaceMoveCommit',{id:payload.id,updates});
 }catch{send('workspaceMoveCommit',{id:payload.id,error:'链接检查未完成，原文件尚未移动。'});}
}

function sessionPosition(){const range=view.state.selection.main;return {anchor:range.anchor,head:range.head,scroll:view.scrollDOM.scrollTop,scrollLeft:view.scrollDOM.scrollLeft,sourceMode,reading};}
// Hidden WebKit windows can suspend RAF, while later height measurements adjust scroll anchoring.
// Retry once after that adjustment; genuine user input cancels both deferred restores.
function restoreSessionScroll(owner,position){
 const doc=owner.state.doc,selection=owner.state.selection,events=['pointerdown','wheel','touchstart','keydown','beforeinput','input','compositionstart'];let stopped=false;
 const stop=()=>{if(stopped)return;stopped=true;clearTimeout(first);clearTimeout(last);for(const type of events)owner.dom.removeEventListener(type,stop,true);};
 const restore=final=>{if(stopped)return;if(view!==owner||owner.state.doc!==doc||!owner.state.selection.eq(selection)){stop();return;}owner.scrollDOM.scrollTop=Math.max(0,Number(position.scroll)||0);owner.scrollDOM.scrollLeft=Math.max(0,Number(position.scrollLeft)||0);if(final)stop();};
 const first=setTimeout(()=>restore(false),180),last=setTimeout(()=>restore(true),360);
 for(const type of events)owner.dom.addEventListener(type,stop,{capture:true,passive:true});
 requestAnimationFrame(()=>requestAnimationFrame(()=>restore(true)));
}
function queueSessionPosition(){clearTimeout(sessionPositionTimer);sessionPositionTimer=setTimeout(()=>{if(view&&activeTabID&&!isComposing(view)&&!mediaBusy)send('sessionPosition',{position:sessionPosition()});},400);}
function stashTab(){if(!view||!activeTabID||closedTabs.has(activeTabID))return;positions.record();const raw=currentRaw();tabStates.set(activeTabID,{previewPending,scientificScope,state:view.state,sourceField,revision,savedRaw,hasPath,conflicted,missingFile,filename,documentKey,sourceMode,reading,fileWriteRestricted,saveFailure,lastSavedAt,lastSuccessfulSave,savingSources:new Map(savingSources),scroll:view.scrollDOM.scrollTop,scrollLeft:view.scrollDOM.scrollLeft,notice:$('notice-text').textContent,noticeVisible:!$('notice').hidden});send('syncTab',{raw,revision,dirty:raw!==savedRaw||conflicted,tabID:activeTabID,position:sessionPosition()});}
function selectTab(id){if(id===activeTabID||isComposing(view)||mediaBusy||closingBatch)return;stashTab();clearTimeout(autosaveTimer);clearTimeout(draftTimer);if(native)send('switchTab',{id});else if(tabStates.has(id))loadDocument({tabID:id});}
function closeTab(id=activeTabID){if(!id||isComposing(view)||mediaBusy||closingBatch)return;stashTab();closingTabID=id;if(id===activeTabID){clearTimeout(autosaveTimer);clearTimeout(draftTimer);}send('closeTab',{id});}
function reopenClosedTab(id){if(!navigationPermitted())return;stashTab();send('reopenClosedTab',typeof id==='string'?{id}:{});}
function showRecentlyClosed(anchor){
  utilityPanel.open({
    anchor,title:'最近关闭的标签',placeholder:'搜索文件名或路径…',
    search:query=>{
      const fold=text=>text.normalize('NFC').toLocaleLowerCase(),needle=fold(query.trim());
      return recentlyClosed.filter(item=>fold(item.name+' '+item.path).includes(needle)).map(item=>({...item,detail:item.path||'未命名文稿'}));
    },
    choose:item=>reopenClosedTab(item.id)
  });
}
function cycleTab(direction){const i=tabItems.findIndex(t=>t.id===activeTabID);if(tabItems.length)selectTab(tabItems[(i+direction+tabItems.length)%tabItems.length].id);}
function dirtyForStatus(){if(feedbackRaw!==savedRaw){const parsed=decodeSource(savedRaw);feedbackBaseline={doc:Text.of(parsed.text.split('\n')),bom:parsed.bom,eols:parsed.eols};feedbackRaw=savedRaw;}const metadata=view.state.field(sourceField);return !view.state.doc.eq(feedbackBaseline.doc)||metadata.bom!==feedbackBaseline.bom||metadata.eols.length!==feedbackBaseline.eols.length||metadata.eols.some((eol,index)=>eol!==feedbackBaseline.eols[index]);}
function renderBackgroundSaveError(){
  const failures=[...tabStates].filter(([id,state])=>id!==activeTabID&&state.saveFailure);
  const [id,state]=failures[0]||[];
  const button=$('background-save-error');
  button.hidden=!id;
  if(!id){delete button.dataset.tab;return;}
  button.dataset.tab=id;
  button.textContent=failures.length===1&&state.saveFailure.accessDenied?`${state.filename} 访问受限`:failures.length===1?`${state.filename} 保存失败`:`${failures.length} 份文稿保存失败`;
  button.title=failures.map(([,entry])=>`${entry.filename} · ${entry.saveFailure.message}`).join('\n');
}
$('background-save-error').onclick=event=>{
  if(!document.querySelector('dialog[open]'))selectTab(event.currentTarget.dataset.tab);
};
function renderSaveStatus(){if(!view)return;renderBackgroundSaveError();const feedback=saveFeedback({hasPath,dirty:dirtyForStatus(),conflict:conflicted&&!saveFailure?.accessDenied,merged:!!view.state.field(mergeAuthorization),pending:savingSources.size,error:saveFailure,savedAt:lastSavedAt,path:documentKey,autoSave:settings.autoSave,reading,fileWriteRestricted});const status=$('save-status');if(status.textContent!==feedback.label)status.textContent=feedback.label;const detail=$('save-status-detail');if(detail.textContent!==feedback.accessibility)detail.textContent=feedback.accessibility;status.dataset.state=feedback.state;status.title=rewriteShortcutHints(feedback.title);if(reading)$('reading-toggle').setAttribute('aria-describedby','save-status-detail');else $('reading-toggle').removeAttribute('aria-describedby');$('save-restricted-copy').hidden=!fileWriteRestricted||(!$('notice').hidden&&!!saveFailure?.accessDenied);$('retry-save').hidden=feedback.state!=='error'||typeof saveFailure?.saveAs!=='boolean';}
function renderSourceMetadata(meta){
 const first=meta.eols[0]??meta.preferred;
 const mixed=meta.eols.some(ending=>ending!==first);
 const ending=mixed?'混合行尾':first==='\r\n'?'CRLF':first==='\r'?'CR':'LF';
 $('encoding').textContent=meta.bom?'UTF-8 BOM':'UTF-8';
 $('encoding').classList.toggle('standard',!meta.bom);
 $('eol').textContent=ending;$('eol').classList.toggle('standard',ending==='LF');
}
function currentRaw(){return encodeSource(view.state.doc.toString(),view.state.field(sourceField));}
function format(action) {
  if(isComposing(view)||view.state.readOnly||!formatCommands[action])return false;
  const result=formatCommands[action](view);view.focus();return result;
}
function persistSettings(){try{localStorage.setItem('mokune.settings',JSON.stringify(settings));}catch{}}
function chosenTheme(){return themes.find(t=>t.id===(settings.followSystem?(systemDark.matches?settings.darkTheme:settings.lightTheme):settings.theme))||themes[0];}
// Style modules stay mounted in the document. Reuse one module across loads
// and themes; fresh HighlightStyle definitions would leak CSS rules each time.
const sharedHighlighting=[syntaxHighlighting(classHighlighter),syntaxHighlighting(HighlightStyle.define([
    {tag:[tags.keyword,tags.modifier,tags.bool,tags.null],color:'var(--keyword)',fontWeight:'600'},
    {tag:[tags.typeName,tags.className,tags.namespace],color:'var(--function)'},
    {tag:[tags.operator,tags.operatorKeyword],color:'var(--accent)'},
    {tag:[tags.propertyName,tags.attributeName],color:'var(--string)'},
    {tag:[tags.string,tags.special(tags.string),tags.character],color:'var(--string)'},
    {tag:[tags.function(tags.variableName),tags.function(tags.propertyName),tags.macroName,tags.definition(tags.variableName)],color:'var(--function)'},
    {tag:[tags.number,tags.integer,tags.float],color:'var(--number)'},
    {tag:[tags.comment,tags.lineComment,tags.blockComment,tags.meta],color:'var(--comment)'},
    {tag:tags.heading,color:'var(--foreground)',fontWeight:'600'},
    {tag:tags.strong,fontWeight:'600'}, {tag:tags.emphasis,fontStyle:'italic'},
    {tag:[tags.url,tags.link],color:'var(--accent)'},
  ]))];
function highlighting(){return sharedHighlighting;}
function readingTheme(theme=chosenTheme()){
  if(settings.readingFont==='theme')return theme;
  return {...theme,style:{...theme.style,bodyFont:'modern',headingFont:'modern'}};
}
function applyTheme() {
  if(isComposing(view)||visualEditor.isOpen()||mediaBusy)return;
  const theme=chosenTheme();
  for(const [key,value] of Object.entries(themeVariables(readingTheme(theme))))document.documentElement.style.setProperty(key,value);
  document.documentElement.style.setProperty('--font-size',`${Number(settings.fontSize)||17}px`);
  document.documentElement.style.setProperty('--line-width',contentWidth(settings.width));
  document.body.classList.toggle('system-reading-font',settings.readingFont==='system');
  document.body.classList.toggle('full-width',settings.width==='full');
  document.body.classList.toggle('dark',theme.dark);
  document.documentElement.style.colorScheme=theme.dark?'dark':'light';
  if(view&&appliedTheme!==theme.id)view.dispatch({effects:[colorConfig.reconfigure(highlighting()),setPreviewPalette.of(theme)]});
  view?.requestMeasure();
  appliedTheme=theme.id;
  for(const card of document.querySelectorAll('[data-theme]')) {const selected=card.dataset.theme===theme.id;card.setAttribute('aria-pressed',selected);card.querySelector('.theme-check').textContent=selected?' ✓':'';}
  if($('theme-source')){const source=$('theme-source');source.textContent=theme.source?'基于 '+theme.english+' · MIT · 查看来源':theme.custom?'自定义主题 · 本地保存':'Mokune 原创主题';source.hidden=false;source.href=theme.source||'#';source.dataset.link=theme.source?'true':'false';$('remove-theme').hidden=!theme.custom;}
  $('reading-font').value=settings.readingFont;
  $('font-size').value=settings.fontSize;$('line-width').value=settings.width;$('follow-system').checked=settings.followSystem;$('auto-save').checked=settings.autoSave;
  send('theme',{dark:theme.dark,background:theme.background});
}
function readingExtensions(){
 return [
  EditorState.readOnly.of(reading),
  EditorView.editable.of(!reading),
  EditorView.contentAttributes.of(reading?{tabindex:'0','aria-readonly':'true','aria-describedby':'save-status-detail'}:{})
 ];
}
function setReading(enabled){if(!view||isComposing(view))return;reading=enabled;const top=view.scrollDOM.scrollTop;view.dispatch({effects:readingConfig.reconfigure(readingExtensions())});document.body.classList.toggle('reading-mode',reading);$('reading-toggle').setAttribute('aria-pressed',String(reading));utilityPanel.refresh();renderSaveStatus();queueSessionPosition();requestAnimationFrame(()=>view.scrollDOM.scrollTop=top);view.focus();}
function modeExtensions(){
 if(sourceMode)return [lineNumbers(),highlightActiveLine(),highlightActiveLineGutter(),foldGutter()];
 return previewPending?[]:[livePreview,taskPreview,blockPreview,scientificPreview,extensionPreview,richPreview];
}
function previewProgress(pending){
 previewPending=pending;
 $('preview-progress').hidden=!pending;
}
function queueInitialPreview(owner){
 clearTimeout(previewTimer);
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(owner!==view||!previewPending)return;
  const finish=()=>{
   if(owner!==view||!previewPending)return;
   if(isComposing(owner)){previewTimer=setTimeout(finish,100);return;}
   previewProgress(false);
   owner.dispatch({effects:modeConfig.reconfigure(modeExtensions())});
  };
  previewTimer=setTimeout(finish,110);
 }));
}
function setMode(source) {
  queueSessionPosition();
  if(composing){queuedMode=source;return;}
  sourceMode=source;if(source&&previewPending)previewProgress(false);document.body.classList.toggle('source-mode',source);
  $('live-mode').classList.toggle('selected',!source);$('source-mode').classList.toggle('selected',source);
  $('live-mode').setAttribute('aria-pressed',!source);$('source-mode').setAttribute('aria-pressed',source);
  const top=view.scrollDOM.scrollTop;
  view.dispatch({effects:modeConfig.reconfigure(modeExtensions())});
  queueCount();
  requestAnimationFrame(()=>{view.scrollDOM.scrollTop=top;});
  view.focus();
}
function updateOutline() {
  floatingOutline.refresh(view.state.doc);
}
let statsTimer;
function renderCount(owner){
 if(owner!==view||isComposing(owner))return;
 const state=owner.state,button=$('word-count'),hasSelection=state.selection.ranges.some(range=>!range.empty);
 const names=hasSelection?selectionComponents(state):[];
 const count=state.selection.ranges.length;
 const prefix=count>1?(hasSelection?`${count} 处 · `:`${count} 个光标 · `):'';
 const label=prefix+(hasSelection?`选区 ${selectionWordCount(state)} 字`:`${documentWordCount(state.doc)} 字`);
 button.textContent=label+(names.length?' · 含'+names.join('、'):'');
 button.title=button.textContent+(names.length?' · 复制范围包含对应 Markdown 原文':' · 文稿与选区统计');
}
function queueCount(owner=view){
 clearTimeout(statsTimer);
 statsTimer=setTimeout(()=>renderCount(owner),75);
}
function updateStats() {
 const pos=view.state.selection.main.head,line=view.state.doc.lineAt(pos);
 $('position').textContent=`${line.number}:${pos-line.from+1}`;
 queueCount();
}
function scheduleStats() {
 queueCount();
 clearTimeout(outlineTimer);outlineTimer=setTimeout(()=>{
  if(!isComposing(view))updateOutline();
 },180);
}
function scheduleSave() {
  clearTimeout(autosaveTimer);clearTimeout(draftTimer);
  if(composing||mediaBusy||closingBatch||visualEditor.isOpen()||closing||(closingTabID&&closingTabID===activeTabID))return;
  if(settings.autoSave&&hasPath&&!conflicted&&!saveFailure&&!fileWriteRestricted)autosaveTimer=setTimeout(()=>{if(!isComposing(view)&&currentRaw()!==savedRaw)save(false);},1200);
  draftTimer=setTimeout(()=>{if(isComposing(view))return;const raw=currentRaw();if(raw===savedRaw&&!conflicted){renderSaveStatus();send('clean',{revision});}else send('draft',{raw,revision,position:sessionPosition()});},800);
}
function save(saveAs=false,extra={}) {
  if(visualEditor.isOpen()){visualEditor.action('save');return;}
  if(isComposing(view)){saveQueued={saveAs,extra};return;}
  clearTimeout(autosaveTimer);
  const raw=currentRaw(),tabID=activeTabID,requestedRevision=revision,requestID=`${Date.now()}-${++saveSerial}`;
  const accessFailure=saveFailure?.accessDenied?saveFailure:null;
  saveFailure=null;
  savingSources.set(revision,{raw,saveAs,requestID,accessFailure});
  renderSaveStatus();
  if(savingSources.size>20)savingSources.delete(savingSources.keys().next().value);
  send(saveAs?'saveAs':'save',{raw,revision,requestID,mergeToken:view.state.field(mergeAuthorization),...extra});
  if(native&&tabID){
    const confirm=()=>{
      const pending=tabID===activeTabID?savingSources:tabStates.get(tabID)?.savingSources;
      if(closedTabs.has(tabID)||pending?.get(requestedRevision)?.requestID!==requestID)return;
      send('confirmSave',{tabID,requestID});
      setTimeout(confirm,2500);
    };
    setTimeout(confirm,2500);
  }
}
$('retry-save').onclick=()=>{
  if(!view||mediaBusy||closingBatch||isComposing(view)||(conflicted&&!saveFailure?.accessDenied)||savingSources.size)return;
  const retry=saveFailure;
  if(typeof retry?.saveAs!=='boolean')return;
  restoreEditorFocus(view);
  save(retry.saveAs);
};
function loadDocument(payload) {
  if(exportPanel.isOpen())exportPanel.close();
  if(payload.tabID&&activeTabID&&payload.tabID!==activeTabID)stashTab();
  const retained=payload.tabID&&!payload.replace?tabStates.get(payload.tabID):null;
  if(!activeTabID||activeTabID===payload.tabID&&!retained)releaseScientificScope(scientificScope);
  if(payload.replace&&payload.tabID){
   releaseScientificScope(tabStates.get(payload.tabID)?.scientificScope);
   tabStates.delete(payload.tabID);
  }
  scientificScope=retained?.scientificScope||createScientificScope();
  activeTabID=payload.tabID||null;
  clearTimeout(editorFeedbackTimer);$('editor-edit-status').textContent='';
  missingSessionPath=payload.missingSessionPath||'';
  fileWriteRestricted=payload.fileWriteRestricted??retained?.fileWriteRestricted??false;
  saveFailure=null;lastSavedAt=null;lastSuccessfulSave=-1;positions.record();utilityPanel.close();documentStats.close();comparison.close();preferences.close();savingSources.clear();pendingImages.clear();deferredImages.length=0;deferredTransfers.length=0;
  clearTimeout(autosaveTimer);clearTimeout(draftTimer);clearTimeout(outlineTimer);
  if(!retained&&payload.position){sourceMode=!!payload.position.sourceMode;reading=!!payload.position.reading;}
  const raw=payload.raw??welcome,metadata=decodeSource(raw),source=sourceExtensions(metadata);
  sourceField=source.field;savedRaw=raw;revision=0;hasPath=!!payload.hasPath;conflicted=false;missingFile=false;composing=false;
  filename=payload.name||'未命名.md';documentKey=payload.documentKey||'';
  if(retained){({sourceField,revision,savedRaw,hasPath,conflicted,missingFile,filename,documentKey,sourceMode,reading,saveFailure=null,lastSavedAt=null,lastSuccessfulSave=-1}=retained);for(const [key,value] of retained.savingSources)savingSources.set(key,value);}
  clearTimeout(previewTimer);
  previewProgress(!sourceMode&&(retained?!!retained.previewPending:metadata.text.length>=180000));
  view?.destroy();
  view=new EditorView({parent:$('editor'),dispatchTransactions:dispatchWithSelection,state:retained?.state||EditorState.create({doc:metadata.text,selection:{anchor:Math.min(metadata.text.length,(frontMatter(metadata.text)?.to??-1)+1)},extensions:[
    selectionHistory,
    source.extensions,documentSearchUI,restoreSearchSelection,spelling.extension,mergeAuthorization,mergeHistory,imageTransfers,linkNavigation,history(),EditorState.allowMultipleSelections.of(true),drawSelection(),textSelectionLayer,visibleTextSelection,codeFolding(),codeLanguage,readingConfig.of(readingExtensions()),preservePasteIndent,EditorState.transactionFilter.of(tr=>tr.docChanged&&(tr.startState.readOnly||mediaBusy||closingBatch)?[]:tr),highlightSpecialChars(),preferencesConfig.of(preferenceExtensions()),
    compositionGuard((active,owner)=>{
      if(owner!==view)return;
      composing=active;sendCompositionState();
      if(active){clearTimeout(autosaveTimer);clearTimeout(draftTimer);return;}
      applyTheme();if(pendingPreferences){pendingPreferences=false;applyEditorPreferences();}centerTyping(owner);
      scheduleStats();fileTree.flush();workspaceSearch.flush();flushImages();flushAttachments();flushLinkMaintenance();
      if(deferredTabLoad){const payload=deferredTabLoad;deferredTabLoad=null;queueMicrotask(()=>loadDocument(payload));}
      if(queuedMode!==null){setMode(queuedMode);queuedMode=null;}
      if(saveQueued){const q=saveQueued;saveQueued=false;save(q.saveAs,q.extra);}else scheduleSave();
    },before=>restoreEols.of(before.field(source.field))),protectGlyphs,previewConfiguration,scientificConfiguration,metadataSourceStyle,
    markdown({base:markdownLanguage,codeLanguages:languages,extensions:[chineseLabelSyntax]}),bracketMatching(),closeBrackets(),search({top:true,createPanel:owner=>createDocumentSearchPanel(owner,{onComposition:active=>{searchComposing=active;sendCompositionState();if(!active&&saveQueued&&!isComposing(view)){const q=saveQueued;saveQueued=false;save(q.saveAs,q.extra);}}})}),
    EditorState.phrases.of({Find:'查找',Replace:'替换','folded code':'已折叠内容',unfold:'展开折叠内容',next:'下一处',previous:'上一处',all:'全选匹配','match case':'区分大小写',regexp:'正则表达式','by word':'全词匹配',replace:'替换','replace all':'全部替换',close:'关闭查找','No matches found':'没有匹配内容'}),
    colorConfig.of(highlighting()),modeConfig.of(modeExtensions()),
    EditorView.contentAttributes.of({'aria-label':'Markdown 文稿','spellcheck':'false','autocapitalize':'off','autocorrect':'off'}),
    Prec.highest(keymap.of([{key:'Enter',run:owner=>owner===view&&!isComposing(owner)&&!mediaBusy&&!closingBatch&&continueListItem(owner)}])),
    keymap.of([
      {key:'Tab',run:owner=>shiftIndent(owner,false),shift:owner=>shiftIndent(owner,true)},
      {key:'Escape',run:owner=>{if(!$('appearance').hidden){closeAppearance();return true;}return !isComposing(owner)&&closeSearchPanel(owner);}},
      ...[['ArrowUp','up'],['ArrowDown','down'],['Cmd-ArrowLeft','left'],['Cmd-ArrowRight','right']].map(([key,direction])=>({
        key,run:owner=>moveOnRenderedLine(owner,direction,false),shift:owner=>moveOnRenderedLine(owner,direction,true)
      })),
      ...[['Alt-ArrowLeft',false],['Alt-ArrowRight',true]].map(([mac,right])=>({
        mac,run:owner=>moveByWord(owner,right,false),shift:owner=>moveByWord(owner,right,true)
      })),
      {mac:'Alt-Backspace',run:owner=>deleteByWord(owner,false),preventDefault:true},
      {mac:'Alt-Delete',run:owner=>deleteByWord(owner,true),preventDefault:true},
      {key:'Mod-d',run:owner=>selectOccurrences(owner,false,editorFeedback),preventDefault:true},
      {key:'Mod-Shift-l',run:owner=>selectOccurrences(owner,true,editorFeedback),preventDefault:true},
      {key:'Home',run:owner=>goToLineBoundary(owner,false),shift:owner=>goToLineBoundary(owner,false,true),preventDefault:true},
      {key:'End',run:owner=>goToLineBoundary(owner,true),shift:owner=>goToLineBoundary(owner,true,true),preventDefault:true},
      {key:'Shift-Alt-ArrowUp',run:owner=>duplicateSelectedLines(-1,owner)},
      {key:'Shift-Alt-ArrowDown',run:owner=>duplicateSelectedLines(1,owner)},
      {key:'Alt-ArrowUp',run:owner=>moveSelectedLines(-1,owner)},
      {key:'Alt-ArrowDown',run:owner=>moveSelectedLines(1,owner)},
      ...closeBracketsKeymap,...defaultKeymap,...historyKeymap,...searchKeymap,...foldKeymap
    ]),
    EditorView.updateListener.of(update=>{
      const metadataChanged=update.startState.field(sourceField)!==update.state.field(sourceField),authorizationChanged=update.startState.field(mergeAuthorization)!==update.state.field(mergeAuthorization);
      if(authorizationChanged){conflicted=true;showNotice(update.state.field(mergeAuthorization)?rewriteShortcutHints('合并已应用，尚未保存。可用 ⌘Z 撤销，确认后按 ⌘S 保存。'):'已撤销合并，原有编辑已恢复。可重新比较或另存副本。',true);}
      if(update.docChanged||metadataChanged||authorizationChanged){revision++;renderSaveStatus();send('changed',{revision});scheduleStats();scheduleSave();positions.queue();if(!authorizationChanged)centerTyping(update.view);}
      if(metadataChanged)renderSourceMetadata(update.state.field(sourceField));
      if(update.docChanged){floatingOutline.changed(update);workspaceSearch.changed();}
      if(update.selectionSet||update.docChanged){publishEditorContext();queueSessionPosition();positions.queue();updateStats();if(!isComposing(update.view))floatingOutline.selection(update.state.selection.main.head);}
      if(foldedRanges(update.startState)!==foldedRanges(update.state)){queueCount(update.view);floatingOutline.markFolds();}
      if(update.viewportChanged||update.geometryChanged)floatingOutline.measure();
    })
  ]})});
  bindScientificScope(view,scientificScope);
  view.dispatch({effects:[setImageBase.of(payload.imageBase||''),setPreviewPalette.of(chosenTheme())]});
  if(!retained&&!payload.recovered){feedbackRaw=savedRaw;feedbackBaseline={doc:view.state.doc,bom:metadata.bom,eols:metadata.eols};}
  floatingOutline.attach(view,previewPending);if(previewPending)queueInitialPreview(view);fileTree.setDocument();if(!retained&&!payload.position)positions.restore(view,documentKey);else if(retained){const owner=view;requestAnimationFrame(()=>{if(view===owner){view.scrollDOM.scrollTop=retained.scroll;view.scrollDOM.scrollLeft=retained.scrollLeft;}});}view.scrollDOM.addEventListener('scroll',()=>{positions.queue();queueSessionPosition();},{passive:true});
  if(!retained&&payload.position&&settings.rememberPosition){const owner=view,p=payload.position,limit=n=>Math.max(0,Math.min(owner.state.doc.length,Number(n)||0));owner.dispatch({selection:{anchor:limit(p.anchor),head:limit(p.head)}});restoreSessionScroll(owner,p);}
  inputEvents=[];
  for(const type of ['keydown','beforeinput','input','compositionstart','compositionupdate','compositionend']) {
    const owner=view;
    view.contentDOM.addEventListener(type,event=>{
      if(owner!==view)return;
      inputEvents.push({type,trusted:event.isTrusted,code:event.code||'',keyCode:event.keyCode||0,inputType:event.inputType||'',composing:!!event.isComposing,head:view.state.selection.main.head});
      if(inputEvents.length>12)inputEvents.shift();
    },true);
  }
  $('filename').textContent=filename;
  $('folder-label').textContent=payload.folder||'';
  renderSourceMetadata(view.state.field(sourceField));
  $('save-status').textContent=payload.recovered?'恢复的草稿':hasPath?'已保存':'新文稿';
  $('notice').hidden=true;
  if(retained){$('save-status').textContent=conflicted?'发现外部更改':currentRaw()!==savedRaw?'未保存':hasPath?'已保存':'新文稿';if(saveFailure)showNotice(saveFailure.message);else if(conflicted)showNotice(missingFile?'原位置找不到文稿。请定位原文稿或另存当前编辑。':'磁盘上的文件已更新。你的编辑已保留，请比较版本或另存副本。',true);else if(retained.noticeVisible)showNotice(retained.notice,false);}
  document.body.classList.toggle('source-mode',sourceMode);$('live-mode').classList.toggle('selected',!sourceMode);$('source-mode').classList.toggle('selected',sourceMode);$('live-mode').setAttribute('aria-pressed',!sourceMode);$('source-mode').setAttribute('aria-pressed',sourceMode);document.body.classList.toggle('reading-mode',reading);$('reading-toggle').setAttribute('aria-pressed',reading);
  appliedTheme='';applyTheme();view.dispatch({effects:preferencesConfig.reconfigure(preferenceExtensions())});updateStats();scheduleStats();view.focus();if(retained)scheduleSave();
  if(missingSessionPath)showMissingSessionPath();
  else if(payload.restoreNotice&&!retained)showNotice(payload.restoreNotice);
  publishEditorContext();
  if(payload.recovered&&!retained){revision++;send('changed',{revision});savedRaw=payload.savedRaw??'\0';scheduleSave();}
  renderSaveStatus();
}
function applyFileWriteAccess(state,restricted){
  state.fileWriteRestricted=restricted;
  if(!restricted&&state.saveFailure?.originRestricted){
    state.saveFailure={...state.saveFailure,writeRestricted:false,originRestricted:false,accessDenied:false,
      permissionRestored:true,message:'文件写入权限已恢复。可以重试保存当前稿。'};
    return true;
  }
  return false;
}
function registerSaveFailure(state,payload){
  if(payload.operation==='access'){
    state.saveFailure={message:payload.message,revision:payload.revision,saveAs:false,accessDenied:true};
  }else if(payload.operation==='save'){
    const pending=state.savingSources.get(payload.revision);
    state.savingSources.delete(payload.revision);
    if(!pending&&payload.revision<=(state.lastSuccessfulSave??-1))return false;
    if(payload.originRestricted)state.fileWriteRestricted=true;
    state.saveFailure={message:payload.message,revision:payload.revision,saveAs:pending?.saveAs??(payload.accessDenied?false:undefined),accessDenied:!!payload.accessDenied,writeRestricted:!!payload.writeRestricted,originRestricted:!!payload.originRestricted};
  }
  return true;
}
function showNotice(message,conflict=false) {
  conflicted=conflicted||conflict;if(conflicted)clearTimeout(autosaveTimer);
  $('notice-text').textContent=message;$('notice').hidden=false;renderSaveStatus();
  const accessDenied=!!saveFailure?.accessDenied;
  $('copy-conflicted-source').hidden=!conflicted;
  $('compare-file').hidden=!conflicted||missingFile||accessDenied;$('reload-file').hidden=!conflicted||missingFile||accessDenied;$('save-copy').hidden=!conflicted&&!accessDenied&&!missingSessionPath;$('locate-moved-file').hidden=!missingFile&&!missingSessionPath;
  $('remove-missing-session-file').hidden=!missingSessionPath;
}
function updateSidebarState(){
 $('sidebar-toggle').setAttribute('aria-expanded',String($('sidebar').getClientRects().length>0));
}
new ResizeObserver(updateSidebarState).observe($('sidebar'));
updateSidebarState();
function toggleSidebar(){
  if(isComposing(view))return;
  const sidebar=$('sidebar');
  if(innerWidth<=900){sidebar.classList.toggle('force-visible');sidebar.hidden=false;}
  else sidebar.hidden=!sidebar.hidden;
  updateSidebarState();
}
function toggleFocus(){document.body.classList.toggle('focus-mode');$('focus-toggle').setAttribute('aria-pressed',document.body.classList.contains('focus-mode'));}
function setAppearance(visible){
 $('appearance').hidden=!visible;
 $('appearance-toggle').setAttribute('aria-expanded',String(visible));
}
function closeAppearance(){setAppearance(false);view?.focus();}
function themeCard(theme) {
  const button=document.createElement('button');button.className='theme-card';button.dataset.theme=theme.id;button.setAttribute('aria-label',`${theme.name} ${theme.english}`);button.setAttribute('aria-pressed','false');
  button.innerHTML='<div class="theme-mini"><strong>文字，有自己的秩序。</strong><div class="theme-mini-line"></div><div class="theme-mini-line"></div><div class="theme-mini-quote">让思路慢慢展开</div><div class="theme-mini-code"><i>let</i> idea = <em>"hello"</em>;</div></div><div class="theme-name"><span class="theme-label"></span><span class="theme-check"></span></div><small class="theme-description"></small>';
  button.querySelector('.theme-label').textContent=theme.name;button.querySelector('.theme-description').textContent=theme.subtitle||theme.english;
  const miniature=button.querySelector('.theme-mini');for(const [key,value]of Object.entries(themeVariables(theme)))miniature.style.setProperty(key,value);
  button.addEventListener('click',()=>{settings.theme=theme.id;if(theme.dark)settings.darkTheme=theme.id;else settings.lightTheme=theme.id;settings.followSystem=false;persistSettings();applyTheme();});return button;
}
function renderThemes(){for(const id of ['writing-themes','developer-themes','community-themes','custom-themes'])$(id).replaceChildren();themes.forEach((theme,index)=>$(theme.custom?'custom-themes':theme.source?'community-themes':index<6?'writing-themes':'developer-themes').append(themeCard(theme)));$('custom-theme-section').hidden=!customThemes.length;}
function themeStatus(message){$('theme-status').textContent=message;}
function importTheme(raw){
  if(isComposing(view)){themeStatus('请先完成当前输入，再导入主题。');return;}
  try{if(customThemes.length>=20)throw new Error('已保存 20 个自定义主题，请先移除不再使用的主题。');const theme=parseTheme(raw,chosenTheme());const next=[...customThemes,theme];localStorage.setItem('mokune.customThemes',JSON.stringify(next));customThemes=next;themes.push(theme);settings.theme=theme.id;settings.followSystem=false;persistSettings();renderThemes();applyTheme();themeStatus('已导入 '+theme.name);}
  catch(error){themeStatus(error.message);}
}
renderThemes();
$('theme-source').onclick=event=>{if(event.currentTarget.dataset.link!=='true')event.preventDefault();};
$('import-theme').onclick=()=>{if(isComposing(view))return;if(native)send('importTheme');else $('theme-file').click();};
$('theme-file').onchange=async event=>{const file=event.target.files[0];if(file)importTheme(await file.text());event.target.value='';};
$('export-theme').onclick=()=>{const theme=chosenTheme(),raw=serializeTheme(theme);if(native)send('exportTheme',{raw,name:theme.name});else{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([raw],{type:'application/json'}));a.download=theme.id+'.mokune-theme.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}};
$('remove-theme').onclick=()=>{const theme=chosenTheme();if(!theme.custom||isComposing(view))return;customThemes=customThemes.filter(t=>t.id!==theme.id);themes.splice(themes.indexOf(theme),1);localStorage.setItem('mokune.customThemes',JSON.stringify(customThemes));settings.theme='paper';settings.followSystem=false;if(settings.lightTheme===theme.id)settings.lightTheme='paper';if(settings.darkTheme===theme.id)settings.darkTheme='graphite';persistSettings();renderThemes();applyTheme();themeStatus('已移除自定义主题');};
const icons={
 'sidebar-toggle':'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
 'appearance-toggle':'<path d="M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M8 15v4"/>',
 'focus-toggle':'<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>'
};
for(const [id,path]of Object.entries(icons))$(id).innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
$('navigate-back').onclick=()=>navigateHistory('back');$('navigate-forward').onclick=()=>navigateHistory('forward');
$('position').onclick=()=>showGoTo();
$('commands-toggle').onclick=()=>showCommands();
document.querySelectorAll('[data-help-guide]').forEach(button=>button.onclick=()=>showHelp());
document.addEventListener('keydown',dispatchKeybinding,true);
$('find-toggle').onclick=()=>{if(view&&!isComposing(view))openSearchPanel(view);};
$('sidebar-toggle').onclick=toggleSidebar;$('focus-toggle').onclick=toggleFocus;
$('appearance-toggle').onclick=()=>setAppearance($('appearance').hidden);$('appearance-close').onclick=closeAppearance;
$('live-mode').onclick=()=>setMode(false);$('source-mode').onclick=()=>setMode(true);
$('open-file').onclick=()=>send('open');$('new-file').onclick=()=>send('new');
$('input-source').onclick=()=>send('inputSourceMenu');
$('locate-moved-file').onclick=()=>{if(!view||isComposing(view)||mediaBusy||closingBatch)return;stashTab();send('locateMovedDocument');};
$('remove-missing-session-file').onclick=()=>{if(missingSessionPath)closeTab();};$('save-copy').onclick=()=>save(true);$('reload-file').onclick=()=>send('reload');
$('copy-conflicted-source').onclick=async()=>{
  if(!view||!conflicted||isComposing(view)||mediaBusy)return;
  const owner=view,text=currentRaw();
  try{
    if(native)await requestUtility('copyDocumentText',{text});
    else await navigator.clipboard.writeText(text);
    if(view===owner&&conflicted)showNotice('已复制当前稿全文。');
  }catch(error){if(view===owner&&conflicted)showNotice(error.message);}
};
$('dismiss-notice').onclick=()=>{$('notice').hidden=true;renderSaveStatus();};
$('save-restricted-copy').onclick=()=>{if(view&&!mediaBusy&&!closingBatch&&!isComposing(view)&&!document.querySelector('dialog[open]'))save(true);};
$('compare-file').onclick=compareDisk;
$('reading-toggle').onclick=()=>setReading(!reading);
$('word-count').onclick=()=>documentStats.open();
$('reading-font').onchange=event=>{settings.readingFont=event.target.value==='theme'?'theme':'system';persistSettings();applyTheme();};
$('font-size').onchange=event=>{settings.fontSize=Number(event.target.value);persistSettings();applyTheme();};
$('line-width').onchange=event=>{settings.width=event.target.value==='full'?'full':Number(event.target.value);persistSettings();applyTheme();};

$('follow-system').onchange=event=>{settings.followSystem=event.target.checked;persistSettings();applyTheme();};
systemDark.addEventListener('change',()=>{if(settings.followSystem)applyTheme();});
document.addEventListener('keydown',event=>{if(event.isComposing||isComposing(view))return;if(event.key==='Escape'&&!$('appearance').hidden){closeAppearance();event.preventDefault();}});

window.mokune={
  diagnostics(){return {scientificCacheEntries:scientificCacheSize(),hasFocus:view.hasFocus,documentFocused:document.hasFocus(),activeElement:document.activeElement?.className||document.activeElement?.tagName,contentEditable:view.contentDOM.contentEditable,readOnly:view.state.readOnly,editable:view.state.facet(EditorView.editable),composing,selection:view.state.selection.main.toJSON(),inputEvents};},
  receive(payload){
    if(payload.type==='keybindingsState'){keybindingSettings.state(payload.overrides);return;}
    if(payload.type==='shortcutCapture'){keybindingSettings.capture(payload.event);return;}
    if(payload.type==='shortcutCommand'){dispatchShortcutCommand(payload.commandID);return;}
    if(payload.type==='action'&&['undo','redo'].includes(payload.action)&&!isComposing(view)&&!visualEditor.isOpen()&&!mediaBusy){const history=fieldHistories.get(document.activeElement);if(history){history.command(payload.action);return;}}
    if(payload.type==='action'&&Object.hasOwn(zoomDirections,payload.action)){changeInterfaceZoom(zoomDirections[payload.action]);return;}
    if(payload.type==='windowActivity'){updateWindowActivity(payload.active);return;}
    if(payload.type==='shortcutHints'){shortcutHints.show(payload.visible);return;}
    if(payload.type==='action'&&(utilityPanel.isOpen()||helpGuide.isOpen()||preferences.isOpen()||exportPanel.isOpen()||workspaceSearch.isOpen())){
      if(payload.action==='closeTab'){if(workspaceSearch.isOpen())workspaceSearch.close();else if(exportPanel.isOpen())exportPanel.close();else if(helpGuide.isOpen())helpGuide.close();else if(preferences.isOpen())preferences.close();else utilityPanel.close();return;}
      if(payload.action==='undo'||payload.action==='redo'){
        if(!isComposing(view)){if(helpGuide.isOpen())helpGuide.action(payload.action);else if(preferences.isOpen())preferences.action(payload.action);else utilityPanel.action(payload.action);}return;
      }
      if(exportPanel.isOpen()||workspaceSearch.isOpen()&&!['workspaceSearch','workspaceReplace'].includes(payload.action)||['format','toggleTask','importImage','importAttachment'].includes(payload.action))return;
    }
    if(mediaBusy&&payload.type==='load'){deferredMediaLoad=payload;return;}
    if(mediaBusy&&payload.type==='action'){if(workspaceReplacement.isOpen())workspaceReplacement.action(payload.action);else if(resourceManager.isOpen())resourceManager.action(payload.action);else if(conflictMerge.isOpen())conflictMerge.action(payload.action);return;}
    if(visualEditor.isOpen()&&['documentData','workspaceFiles','workspaceSearchResults','themeFile'].includes(payload.type)){deferredVisualMessages.push(payload);return;}
    if(visualEditor.isOpen()&&payload.type==='load'){deferredVisualLoad=payload;return;}
    if(visualEditor.isOpen()&&payload.type==='action'){visualEditor.action(payload.action);return;}
    if(payload.tabID&&payload.tabID!==activeTabID&&['saved','saveCancelled','conflict','error','relocated','fileWriteAccess'].includes(payload.type)){
      const state=tabStates.get(payload.tabID);
      if(!state)return;
      if(payload.type==='conflict'){
        state.conflicted=true;
        state.missingFile=!!payload.missing;
        state.savingSources.clear();
      }
      if(payload.type==='fileWriteAccess')applyFileWriteAccess(state,!!payload.restricted);
      if(payload.type==='relocated'){
        if(typeof payload.fileWriteRestricted==='boolean')state.fileWriteRestricted=payload.fileWriteRestricted;
        if(payload.resolvedMissing){state.conflicted=false;state.missingFile=false;state.noticeVisible=false;state.hasPath=true;if(typeof payload.savedRaw==='string')state.savedRaw=payload.savedRaw;}
        state.filename=payload.name;state.documentKey=payload.documentKey;
        state.state=state.state.update({effects:setImageBase.of(payload.imageBase||'')}).state;
      }
      if(payload.type==='saveCancelled'){
        state.saveFailure??=state.savingSources.get(payload.revision)?.accessFailure;
        state.savingSources.delete(payload.revision);
      }
      if(payload.type==='error')registerSaveFailure(state,payload);
      if(payload.type==='saved'){
        const pending=state.savingSources.get(payload.revision);
        if(payload.requestID&&pending?.requestID!==payload.requestID)return;
        if(payload.revision>=(state.lastSuccessfulSave??-1)){
          state.lastSavedAt=Date.now();state.lastSuccessfulSave=payload.revision;
          if(!state.saveFailure||payload.revision>=state.saveFailure.revision)state.saveFailure=null;
          if(pending)state.savedRaw=pending.raw;
          if(state.revision===payload.revision){state.conflicted=false;state.missingFile=false;state.noticeVisible=false;state.notice='';}
          state.hasPath=true;state.fileWriteRestricted=false;state.filename=payload.name;state.documentKey=payload.documentKey||state.documentKey;
          for(const key of state.savingSources.keys())if(key<=payload.revision)state.savingSources.delete(key);
        }
        state.savingSources.delete(payload.revision);
      }
      renderBackgroundSaveError();
      return;
    }
    switch(payload.type){
      case 'tabCloseBatch':closingBatch=!!payload.active;tabBar.setBusy(closingBatch);if(closingBatch){clearTimeout(autosaveTimer);clearTimeout(draftTimer);}else scheduleSave();break;
      case 'tabs':canReopenClosedTabs=!!payload.canReopen;tabItems=payload.items;recentlyClosed=payload.closed||[];tabBar.render(tabItems,payload.active,payload.canReopen,recentlyClosed.length>0);renderMissingSessionFiles();break;
      case 'restoreClosedPosition':if(payload.tabID===activeTabID&&view&&!isComposing(view)){const p=payload.position,limit=n=>Math.max(0,Math.min(view.state.doc.length,Number(n)||0));view.dispatch({selection:{anchor:limit(p.anchor),head:limit(p.head)}});restoreSessionScroll(view,p);}break;
      case 'tabClosed':closedTabs.add(payload.id);releaseScientificScope(payload.id===activeTabID?scientificScope:tabStates.get(payload.id)?.scientificScope);tabStates.delete(payload.id);closingTabID=null;renderBackgroundSaveError();break;
      case 'navigationState':$('navigate-back').disabled=!payload.back;$('navigate-forward').disabled=!payload.forward;break;
      case 'workspaceSearchProgress':workspaceSearch.progress(payload);break;
      case 'spellingResult':
      case 'keybindingsResult':
      case 'clipboardResult':
      case 'resourceResult':
      case 'workspaceReplaceResult':
      case 'workspaceSearchResults':
      case 'documentData':
      case 'workspaceFiles':{const request=utilityRequests.get(payload.id);if(request){clearTimeout(request.timer);utilityRequests.delete(payload.id);payload.error?request.reject(Object.assign(new Error(payload.error),{errorKind:payload.errorKind,canUndo:payload.canUndo,stale:payload.stale,issues:payload.issues,issueCount:payload.issueCount,workspaceToken:payload.workspaceToken})):request.resolve(payload);}break;}
      case 'imageImported':{const request=utilityRequests.get(payload.id);if(request){clearTimeout(request.timer);utilityRequests.delete(payload.id);payload.error?request.reject(Object.assign(new Error(payload.error),{canUndo:payload.canUndo,stale:payload.stale,issues:payload.issues,issueCount:payload.issueCount,workspaceToken:payload.workspaceToken})):request.resolve(payload);}else imageImported(payload);break;}
      case 'themeFile':importTheme(payload.raw);break;
      case 'themeStatus':themeStatus(payload.message);break;
      case 'workspace':fileTree.setWorkspace(payload);workspaceSearch.setWorkspace(payload);break;
      case 'directoryChildren':fileTree.receive(payload);break;
      case 'workspaceError':fileTree.error(payload.message);break;
      case 'workspaceMutationResult':fileTree.result(payload);break;
      case 'workspaceMovePlan':planWorkspaceMove(payload);break;
      case 'linkMaintenance':applyLinkMaintenance(payload);break;
      case 'fileWriteAccess':{
        const state={saveFailure,fileWriteRestricted};
        const restored=applyFileWriteAccess(state,!!payload.restricted);
        ({saveFailure,fileWriteRestricted}=state);
        if(restored&&!$('notice').hidden)showNotice(saveFailure.message);
        else renderSaveStatus();
        scheduleSave();
        break;
      }
      case 'relocated':
        if(typeof payload.fileWriteRestricted==='boolean')fileWriteRestricted=payload.fileWriteRestricted;
        if(payload.resolvedMissing){missingFile=false;missingSessionPath='';hasPath=true;conflicted=false;$('notice').hidden=true;if(typeof payload.savedRaw==='string')savedRaw=payload.savedRaw;}
        positions.record();documentKey=payload.documentKey||documentKey;positions.queue();
        filename=payload.name;$('filename').textContent=filename;
        $('folder-label').textContent=payload.folder||'';
        view.dispatch({effects:setImageBase.of(payload.imageBase||'')});
        if(currentRaw()!==savedRaw)send('draft',{raw:currentRaw()});
        renderSaveStatus();
        break;
      case 'exportImages':{const settle=exportRequests.get(payload.id);if(settle)payload.error?settle(new Error(payload.error),true):settle(payload.images);break;}
      case 'pdfPreviewAvailable':exportPanel.enablePreview();break;
      case 'pdfPreviewPage':if(exportJob?.preview&&exportJob.id===payload.exportID)exportPanel.receivePreview(payload);break;
      case 'exportProgress':if(exportJob?.id===payload.exportID)exportStatus(payload.message);break;
      case 'exportPathUnavailable':exportPathAvailable=false;if(!exportJob)exportStatus(payload.message);break;
      case 'exportFinished':
        if(!exportJob||exportJob.id!==payload.exportID)break;
        if(exportJob.preview){
          finishExport(exportJob,'');exportPanel.receivePreview({error:payload.error||'预览已取消'});break;
        }
        if(exportJob.printing)finishExport(exportJob,payload.error?'打印未完成 · '+payload.error:payload.printed?'已提交打印':'已取消打印',payload.canReveal===true);
        else finishExport(exportJob,payload.error?'导出未完成 · '+payload.error:payload.cancelled?'已取消导出':`${payload.format==='pdf'?'PDF':'HTML'} 已导出`,payload.canReveal===true);
        if(!visualEditor.isOpen()&&!isComposing(view)&&!document.querySelector('dialog[open]'))view.focus();
        break;
      case 'inputSource':$('input-source').textContent=payload.name;$('input-source').title='选择输入法 · '+payload.name;break;
      case 'load':if(payload.tabID&&payload.tabID!==activeTabID&&isComposing(view)){deferredTabLoad=payload;break;}loadDocument(payload);break;
      case 'saveCancelled':
        saveFailure??=savingSources.get(payload.revision)?.accessFailure;
        savingSources.delete(payload.revision);
        if(saveFailure?.accessDenied)showNotice(saveFailure.message);else renderSaveStatus();
        break;
      case 'saved':
        if(payload.requestID&&savingSources.get(payload.revision)?.requestID!==payload.requestID)break;
        if(payload.revision<lastSuccessfulSave){savingSources.delete(payload.revision);renderSaveStatus();break;}
        lastSavedAt=Date.now();lastSuccessfulSave=Math.max(lastSuccessfulSave,payload.revision);if(!saveFailure||payload.revision>=saveFailure.revision)saveFailure=null;
        if(payload.documentKey&&documentKey!==payload.documentKey){positions.record();documentKey=payload.documentKey;positions.queue();}
        if(payload.imageBase)view.dispatch({effects:setImageBase.of(payload.imageBase)});
        hasPath=true;fileWriteRestricted=false;missingSessionPath='';filename=payload.name;$('filename').textContent=filename;
        if(savingSources.has(payload.revision))savedRaw=savingSources.get(payload.revision).raw;else if(payload.revision===revision)savedRaw=currentRaw();
        for(const key of savingSources.keys())if(key<=payload.revision)savingSources.delete(key);if(payload.revision===revision){conflicted=false;missingFile=false;$('notice').hidden=true;}
        if(currentRaw()===savedRaw&&!conflicted){send('clean',{revision});}else scheduleSave();renderSaveStatus();
        break;
      case 'conflict':savingSources.clear();missingFile=!!payload.missing;showNotice(missingFile?'原位置找不到文稿。请定位原文稿或另存当前编辑。':'磁盘上的文件已更新。你的编辑已保留，可逐段比较合并，或另存副本。',true);break;
      case 'error':{
        const state={savingSources,lastSuccessfulSave,saveFailure,fileWriteRestricted};
        if(!registerSaveFailure(state,payload)){renderSaveStatus();break;}
        saveFailure=state.saveFailure;
        fileWriteRestricted=state.fileWriteRestricted;
        showNotice(payload.message);
        break;
      }
      case 'action':
        if(payload.action==='prepareQuit'){if(isComposing(view)){send('quitDeferred');break;}closing=true;stashTab();clearTimeout(autosaveTimer);clearTimeout(draftTimer);send('quitReady');break;}
        if(payload.action==='closeCancelled'){closing=false;closingTabID=null;scheduleSave();break;}
        if(payload.action==='closeTab')closeTab();
        if(payload.action==='previousTab')cycleTab(-1);
        if(payload.action==='nextTab')cycleTab(1);
        if(payload.action==='reopenClosedTab')reopenClosedTab();
        if(payload.action==='focusEditor'){view.focus();break;}
        if(isComposing(view)&&!['save','saveAs'].includes(payload.action))break;
        if(payload.action==='save')save(false,payload.extra||{});
        if(payload.action==='saveAs')save(true);
        if(payload.action==='export')exportPanel.open();
        if(payload.action==='exportPDF')exportDocument('pdf');
        if(payload.action==='exportHTML')exportDocument('html');
        if(payload.action==='undo')undo(view);
        if(payload.action==='redo')redo(view);
        if(payload.action==='preferences')preferences.open();
        if(payload.action==='openLink')openLink();
        if(payload.action==='navigateBack')navigateHistory('back');
        if(payload.action==='navigateForward')navigateHistory('forward');
        if(payload.action==='navigateAnchor')jumpAnchor(payload.fragment);
        if(payload.action==='tableTools')showTableTools();
        if(payload.action==='compareDisk')compareDisk();
        if(payload.action==='versions')showVersions();
        if(payload.action==='reading')setReading(!reading);
        if(payload.action==='statistics')documentStats.open();
        if(payload.action==='resources')resourceManager.open();
        if(payload.action==='importAttachment')importAttachment();
        if(payload.action==='importImage')insertLocalImage();
        if(payload.action==='toggleTask')toggleCurrentTask(view);
        if(payload.action==='goTo')showGoTo();
        if(payload.action==='navigateLine')navigateLine(payload.line,payload.column,payload.length);
        if(payload.action==='workspaceSearch')showWorkspaceSearch();
        if(payload.action==='workspaceReplace')workspaceSearch.openReplacement();
        if(payload.action==='commands')showCommands();
        if(payload.action==='help')showHelp();
        if(payload.action==='quickOpen')showQuickOpen();
        if(payload.action==='find')openSearchPanel(view);
        if(payload.action==='source')setMode(!sourceMode);
        if(payload.action==='sidebar')toggleSidebar();
        if(payload.action==='outline')floatingOutline.open();
        if(payload.action==='format')format(payload.name);
        if(payload.action==='focus')toggleFocus();
        if(payload.action==='appearance')setAppearance($('appearance').hidden);
        break;
    }
  },
  snapshot(){return {raw:currentRaw(),text:view.state.doc.toString(),revision,composing,theme:chosenTheme().id,sourceMode,reading,selection:view.state.selection.toJSON(),metadata:view.state.field(sourceField)};},
};

function browserCommand(command,payload){
  if(command==='openDocumentLink'){if(payload.reference?.startsWith('#'))jumpAnchor(payload.reference);else showNotice('本地文稿链接请在 Mac 应用中使用。');}
  if(command==='compareDisk')window.mokune.receive({type:'documentData',id:payload.id,error:'磁盘比较请在 Mac 应用中使用。'});
  if(command==='versions')window.mokune.receive({type:'documentData',id:payload.id,error:'版本历史请在 Mac 应用中使用。'});
  if(command==='importImageData')window.mokune.receive({type:'imageImported',id:payload.id,error:'图片粘贴与拖放请在 Mac 应用中使用。'});
  if(command==='importLocalImage')window.mokune.receive({type:'imageImported',id:payload.id,error:'本地图片导入请在 Mac 应用中使用。'});
  if(command==='workspaceReplace')window.mokune.receive({type:'workspaceReplaceResult',id:payload.id,error:'跨文件替换请在 Mac 应用中使用。'});
  if(command==='searchWorkspace')window.mokune.receive({type:'workspaceSearchResults',id:payload.id,error:'文件夹搜索请在 Mac 应用中使用。'});
  if(command==='queryWorkspaceFiles')window.mokune.receive({type:'workspaceFiles',id:payload.id,error:'文件夹查找请在 Mac 应用中使用。'});
  if(command==='openFolder')fileTree.error('文件夹目录树请在 Mac 应用中打开。');
  if(command==='closeFolder')window.mokune.receive({type:'workspace',token:null});
  if(command==='copyWorkspacePath')window.mokune.receive({type:'clipboardResult',id:payload.id,error:'请在 Mac 应用中复制文件路径。'});
  if(command==='open')$('browser-file').click();
  if(command==='new'&&(!view||currentRaw()===savedRaw||confirm('当前编辑还未保存，确定新建文稿吗？')))loadDocument({raw:'',name:'未命名.md'});
  if(command==='save'||command==='saveAs'){
    const blob=new Blob([new TextEncoder().encode(payload.raw)],{type:'text/markdown;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);savedRaw=payload.raw;renderSaveStatus();$('save-status').textContent='已导出副本';$('save-status').dataset.state='exported';
  }
}
$('browser-file').onchange=async event=>{const file=event.target.files[0];if(!file)return;try{const bytes=await file.arrayBuffer();const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);if(currentRaw()!==savedRaw&&!confirm('当前编辑还未保存，确定打开其他文稿吗？'))return;loadDocument({raw,name:file.name});}catch{showNotice('此文件不是有效的 UTF-8 文本，未进行自动转码。');}event.target.value='';};
addEventListener('pagehide',()=>positions.record());
applyTheme();applyEditorPreferences();applyKeybindings();applyInterfaceZoom();
if(native)send('ready');else{$('preview-label').textContent=rewriteShortcutHints('浏览器预览 · ⌘S 导出副本');loadDocument({raw:welcome,name:'写作札记.md'});}
