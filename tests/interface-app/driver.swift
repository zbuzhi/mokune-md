let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1],isDirectory:true)
var qaCloseAnswers=[NSApplication.ModalResponse](),qaFailSave=false,qaDropSaveReceipt=false
var qaHoldSaveError=false,qaHeldSaveError:[String:Any]?
let qaDocumentPasteboard=NSPasteboard.withUniqueName()
var qaFullDiskTarget:String?,qaBatchResponse:NSApplication.ModalResponse = .alertFirstButtonReturn
var qaBatchTitles=""
func qaBatchSummary(_ alert:NSAlert)->NSApplication.ModalResponse {
 qaBatchTitles=((alert.accessoryView as? NSScrollView)?.documentView as? NSTextView)?.string ?? ""
 return qaBatchResponse
}
var qaCloseResponse:NSApplication.ModalResponse{qaCloseAnswers.isEmpty ? .alertSecondButtonReturn:qaCloseAnswers.removeFirst()}
func qaCheck(_ value:Bool,_ message:String){guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
func qaPause()async{try? await Task.sleep(nanoseconds:150_000_000)}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any?{try await withCheckedThrowingContinuation{c in owner.webView.evaluateJavaScript(script){v,e in if let e=e{c.resume(throwing:e)}else{c.resume(returning:v)}}}}
@MainActor func qaWait(_ owner:AppDelegate,_ script:String)async throws{for _ in 0..<100{if try await qaJS(owner,script) as? Bool==true{return};await qaPause()};throw NSError(domain:"Interface QA wait: "+script,code:1)}
func searchHarnessReady(_ owner:AppDelegate){Task{@MainActor in
 do{
  UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa")
  let root=qaRoot.appendingPathComponent("workspace",isDirectory:true);try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
  func document(_ id:String,_ raw:String)throws->DocumentSession{let entry=DocumentSession(id:id);entry.name=id+".md";entry.url=root.appendingPathComponent(entry.name);entry.baseline=Data(raw.utf8);entry.raw=raw;try entry.baseline!.write(to:entry.url!);return entry}
  let p=try document("p","\u{feff}# 固定\r\n原文\n"),a=try document("a","# A\n正文\n"),b=try document("b","# B\n磁盘版本\n"),c=try document("c","# C\n")
  p.pinned=true;owner.documents=[p,a,b,c];owner.workspace=WorkspaceDirectory(root:root);owner.activateDocument(a);await qaPause()
  owner.setTabPinned(["id":"b","pinned":true]);await qaPause()
  qaCheck(owner.documents.map{$0.id}==["p","b","a","c"] && owner.document===a,"native pinning groups tabs without switching or modifying the active document")
  owner.reorderTabs(["ids":["b","p","c","a"]]);owner.reorderTabs(["ids":["a","a","b","c"]]);await qaPause()
  qaCheck(owner.documents.map{$0.id}==["b","p","c","a"],"native ordering rejects stale/duplicate membership and preserves valid order")
  let archive=try SessionArchive.decode(SessionArchive(owner.documents,active:a.id).encode())
  qaCheck(archive.restore().map{$0.pinned}==[true,true,false,false],"native pinned state persists in the same session archive used at restart")
  owner.closeTab(["id":"c"]);await qaPause();qaCheck(owner.document===a && !owner.documents.contains(where:{$0===c}),"closing a clean background tab does not flash or activate its document")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'reopenClosedTab'})")
  try await qaWait(owner,"document.querySelector('#filename').textContent==='c.md'")
  owner.activateDocument(a);await qaPause();owner.setTabPinned(["id":"b","pinned":false]);b.raw="# B\n需要保留的未保存草稿";b.dirty=true;owner.publishTabs()
  let beforeIDs=owner.documents.map{$0.id};qaCloseAnswers=[.alertSecondButtonReturn];owner.closeTabs(["operation":"others","id":"a"]);await qaPause()
  qaCheck(owner.documents.map{$0.id}==beforeIDs && owner.pendingTabCloses.isEmpty && b.raw!.contains("未保存草稿"),"cancel inside batch close stops remaining closures and preserves the dirty draft")
  qaFailSave=true;qaCloseAnswers=[.alertFirstButtonReturn];owner.closeTabs(["operation":"others","id":"a"])
  try await qaWait(owner,"document.querySelector('#save-status').dataset.state==='error'")
  qaCheck(owner.documents.map{$0.id}==beforeIDs && owner.pendingTabCloses.isEmpty && b.dirty && b.raw?.contains("未保存草稿")==true,"save failure inside batch close stops all later closures without discarding content")
  qaFailSave=false
  qaCloseAnswers=[.alertThirdButtonReturn];owner.closeTabs(["operation":"others","id":"a"]);await qaPause()
  qaCheck(owner.documents.map{$0.id}==["p","a"] && owner.document===a && owner.pendingTabCloses.isEmpty,"close others protects pinned and target tabs while completing confirmed closures")
  let bDisk=try Data(contentsOf:b.url!);qaCheck(bDisk==b.baseline!,"discard in a batch never writes the rejected draft to disk")
  let d=try document("d","# D\n旧内容\n"),e=try document("e","# E\n");d.raw="\u{feff}# D\r\n保存后关闭的中文草稿  \n";d.dirty=true;owner.documents.append(contentsOf:[d,e]);owner.publishTabs();qaCloseAnswers=[.alertFirstButtonReturn]
  owner.closeTabs(["operation":"all","id":"a"])
  try await qaWait(owner,"document.querySelectorAll('#document-tabs [data-tab]').length===1&&document.querySelector('#document-tabs [data-tab]').dataset.tab==='p'")
  let savedD=try Data(contentsOf:d.url!);qaCheck(savedD==Data("\u{feff}# D\r\n保存后关闭的中文草稿  \n".utf8) && owner.documents.first===p && owner.pendingTabCloses.isEmpty,"save during batch close awaits native acknowledgement before closing and retains pinned tabs")
  _ = try await qaJS(owner,"var el=document.querySelector('.cm-content');el.focus();document.execCommand('selectAll');document.execCommand('insertText',false,'# 中文草稿\\n保存失败后保留');")
  qaFailSave=true
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'save'})")
  try await qaWait(owner,"document.querySelector('#save-status').dataset.state==='error'")
  let unchangedP=try Data(contentsOf:p.url!);qaCheck(unchangedP==p.baseline! && p.raw!.contains("保存失败后保留"),"failed native save reports failure and preserves both disk baseline and recovery draft")
  qaFailSave=false
  _ = try await qaJS(owner,"document.querySelector('#retry-save').click()")
  try await qaWait(owner,"document.querySelector('#save-status').dataset.state==='saved'")
  qaCheck((try await qaJS(owner,"document.querySelector('#retry-save').hidden") as? Bool)==true,"retry saves the recovered draft and removes the retry button")
  _ = try await qaJS(owner,"var e=document.querySelector('.cm-content');e.focus();document.execCommand('insertText',false,'补发确认');")
  let beforeReceipt=try await qaJS(owner,"window.mokune.snapshot().raw") as! String
  qaDropSaveReceipt=true
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'save'})")
  await qaPause()
  qaCheck(try Data(contentsOf:p.url!)==Data(beforeReceipt.utf8),"save reaches disk even when its first confirmation is lost")
  qaCheck((try await qaJS(owner,"document.querySelector('#save-status').dataset.state") as? String)=="saving","editor waits for a real confirmation")
  try await qaWait(owner,"document.querySelector('#save-status').dataset.state==='saved'")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==beforeReceipt,"receipt replay updates status without reloading source")
  owner.error("一次普通操作失败");await qaPause()
  qaCheck((try await qaJS(owner,"document.querySelector('#save-status').textContent") as? String)=="已保存","ordinary operation errors cannot overwrite the successful save state")
  _ = try await qaJS(owner,"document.querySelector('.cm-content').focus();document.execCommand('insertText',false,'权限失败时保留');")
  let blockedRaw=try await qaJS(owner,"window.mokune.snapshot().raw") as! String
  qaFailSave=true;qaHoldSaveError=true
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'save'})")
  await qaPause()
  let other=try document("other","# 另一个文稿")
  owner.documents.append(other);owner.activateDocument(other);await qaPause()
  qaHoldSaveError=false
  guard let held=qaHeldSaveError else{throw NSError(domain:"QA expected delayed save error",code:1)}
  owner.send(held)
  try await qaWait(owner,"!document.querySelector('#background-save-error').hidden&&document.querySelector('#save-status').dataset.state==='saved'")
  qaCheck((try await qaJS(owner,"document.querySelector('#background-save-error').textContent") as? String)=="p.md 访问受限","delayed background error names its document without changing the active save state")
  _ = try await qaJS(owner,"document.querySelector('#background-save-error').click()")
  try await qaWait(owner,"document.querySelector('#filename').textContent==='p.md'&&!document.querySelector('#save-copy').hidden&&!document.querySelector('#retry-save').hidden")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==blockedRaw,"following the error reaches the intact draft with Retry and Save As")
  qaFailSave=false
  _ = try await qaJS(owner,"document.querySelector('#retry-save').click()")
  try await qaWait(owner,"document.querySelector('#save-status').dataset.state==='saved'&&document.querySelector('#background-save-error').hidden")
  qaCheck(try Data(contentsOf:p.url!)==Data(blockedRaw.utf8),"restored access saves the latest draft and clears the background error")
  owner.closeTab(["id":other.id]);await qaPause()
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'find'});var input=document.querySelector('.document-search-panel [name=search]');input.value='中文';input.dispatchEvent(new Event('input',{bubbles:true}));")
  try await qaWait(owner,"document.querySelector('.document-search-count').textContent.endsWith('/ 1')")
  _ = try await qaJS(owner,"document.querySelector('.document-search-panel [name=search]').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))")
  await qaPause();qaCheck(owner.composing,"search-field candidate composition reaches the native shortcut/close guard")
  owner.setTabPinned(["id":"p","pinned":false]);qaCheck(p.pinned,"candidate input prevents native tab-management mutations")
  _ = try await qaJS(owner,"document.querySelector('.document-search-panel [name=search]').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
  await qaPause();qaCheck(!owner.composing,"composition end releases the native guard without changing source")
  let mixedDraft="\u{feff}# 当前草稿\r\n第二行  \n第三行\r"
  owner.send(["type":"load","tabID":p.id,"raw":mixedDraft,"hasPath":true,"name":"p.md","replace":true])
  try await qaWait(owner,"window.mokune.snapshot().metadata.bom===true")
  let oldURL=p.url!,movedURL=root.appendingPathComponent("p-moved.md")
  _ = try await qaJS(owner,"document.querySelector('.cm-content').focus();document.execCommand('insertText',false,'迁移时保留的修改');")
  let movedDraft=try await qaJS(owner,"window.mokune.snapshot().raw") as! String
  try FileManager.default.moveItem(at:oldURL,to:movedURL)
  owner.checkExternalChange()
  try await qaWait(owner,"!document.querySelector('#notice').hidden&&!document.querySelector('#locate-moved-file').hidden")
  _ = try await qaJS(owner,"document.querySelector('#copy-conflicted-source').click()")
  try await qaWait(owner,"document.querySelector('#notice-text').textContent==='已复制当前稿全文。'")
  let clipboardBytes=qaDocumentPasteboard.data(forType:.string)
  qaCheck(clipboardBytes==Data(movedDraft.utf8) && movedDraft.contains("\r\n") && movedDraft.hasPrefix("\u{feff}"),"conflict copy writes exact document source including CRLF through the native bridge")
  qaCheck(!owner.reattachMovedDocument(b.url!),"locating refuses a different document")
  qaCheck(owner.reattachMovedDocument(movedURL),"locating accepts the unchanged disk baseline at its new path")
  try await qaWait(owner,"document.querySelector('#filename').textContent==='p-moved.md'&&document.querySelector('#notice').hidden")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==movedDraft,"reattaching changes the path while keeping the unsaved editor")
  qaCheck((try Data(contentsOf:movedURL))==p.baseline!,"reattaching does not overwrite the moved file")
  let first=try document("first","# 旧稿一\n"),second=try document("second","# 旧稿二\n"),third=try document("third","# 旧稿三\n")
  let changed="\u{feff}# 批量草稿\r\n中文  \n"
  for item in [first,second,third]{item.raw=changed+item.id;item.dirty=true}
  owner.documents=[p,first,second,third]
  owner.publishTabs()
  qaBatchResponse = .alertSecondButtonReturn
  owner.closeTabs(["operation":"all"])
  qaCheck(qaBatchTitles=="first.md\nsecond.md\nthird.md" && owner.documents.count==4 && owner.document===p,
          "batch overview lists all dirty targets and Cancel preserves the original tabs before any write")
  qaBatchResponse = .alertFirstButtonReturn
  qaFullDiskTarget="second.md"
  qaCloseAnswers=[.alertFirstButtonReturn,.alertFirstButtonReturn]
  owner.closeTabs(["operation":"all"])
  try await qaWait(owner,"document.querySelector('#notice-text').textContent.includes('已保存 1/3 份')")
  qaCheck((try await qaJS(owner,"document.querySelector('#notice-text').textContent") as? String)?.contains("second.md")==true,
          "disk-full failure names the document and reports completed writes")
  let recovered=try RecoveryArchive.decode(Data(contentsOf:owner.recoveryURL))
  qaCheck(owner.documents.map{$0.id}==["p","second","third"] && owner.pendingTabCloses.isEmpty &&
          recovered.contains{($0["id"] as? String)=="second" && ($0["raw"] as? String)==changed+"second"} &&
          recovered.contains{($0["id"] as? String)=="third" && ($0["raw"] as? String)==changed+"third"},
          "disk-full cancellation leaves failed and unprocessed drafts recoverable")
  qaCheck(try Data(contentsOf:first.url!)==Data((changed+"first").utf8) &&
          Data(contentsOf:second.url!)==second.baseline! && Data(contentsOf:third.url!)==third.baseline!,
          "batch writes only the confirmed document before disk-full failure")
  let protected=try document("protected","# 已保存\r\n"),protectedURL=protected.url!
  owner.documents.append(protected)
  try FileManager.default.setAttributes([.posixPermissions:0o444],ofItemAtPath:protectedURL.path)
  owner.activateDocument(protected)
  try await qaWait(owner,"document.querySelector('#save-status').textContent==='文件不可写'&&!document.querySelector('#save-restricted-copy').hidden")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().reading") as? Bool)==false,
          "a chmod-protected file shows file permission feedback without enabling reading mode")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'navigateLine',line:2,column:1});document.execCommand('insertText',false,'仍可编辑');")
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('仍可编辑')")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'save'});")
  try await qaWait(owner,"document.querySelector('#save-status').dataset.state==='error'&&document.querySelector('#save-status').textContent==='文件不可写'")
  let untouched=try Data(contentsOf:protectedURL)
  qaCheck(untouched==Data("# 已保存\r\n".utf8) && protected.raw?.contains("仍可编辑")==true && protected.dirty,
          "saving a protected original preserves its disk bytes and the editable draft")
  try FileManager.default.setAttributes([.posixPermissions:0o644],ofItemAtPath:protectedURL.path)
  owner.checkExternalChange()
  try await qaWait(owner,"document.querySelector('#save-status').textContent==='可重试保存'")
  _ = try await qaJS(owner,"document.querySelector('#retry-save').click()")
  try await qaWait(owner,"document.querySelector('#save-status').dataset.state==='saved'")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'reading'});")
  try await qaWait(owner,"document.querySelector('#save-status').textContent==='阅读模式'")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().reading&&!document.querySelector('.cm-content').isContentEditable") as? Bool)==true,
          "reading mode changes editor interaction, while writable file feedback remains distinct")
  let lastRequest=protected.saveReceipt?["requestID"] as? String
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'save'});")
  for _ in 0..<30 {
   if protected.saveReceipt?["requestID"] as? String != lastRequest{break}
   await qaPause()
  }
  try await qaWait(owner,"document.querySelector('#save-status').textContent==='阅读模式'")
  qaCheck(protected.saveReceipt?["requestID"] as? String != lastRequest && protected.dirty==false,
          "explicit save remains available in reading mode")
  let pasteRaw="\u{feff}# 测试\r\n  \r\n尾部  \n"
  owner.send(["type":"load","tabID":protected.id,"name":"protected.md","raw":pasteRaw,"hasPath":true,"replace":true])
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('尾部')")
  _ = try await qaJS(owner,"""
     window.mokune.receive({type:'action',action:'reading'});
     window.mokune.receive({type:'action',action:'navigateLine',line:2,column:3});
     var data=new DataTransfer();
     data.setData('text/plain','    - 中文\\n      - 子项  ');
     document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
     """)
  let pasted=try await qaJS(owner,"window.mokune.snapshot().raw") as? String
  qaCheck(pasted=="\u{feff}# 测试\r\n  - 中文\r\n    - 子项  \r\n尾部  \n","WebKit clipboard paste aligns nested Markdown while retaining mixed line endings")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'undo'});")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==pasteRaw,"one native undo restores exact pre-paste bytes")
  let editItems=NSApp.mainMenu?.items.first(where:{$0.submenu?.title=="编辑"})?.submenu?.items ?? []
  let pasteMenu=editItems.first(where:{$0.action==#selector(AppDelegate.pasteMatchingStyle)})
  qaCheck(pasteMenu?.keyEquivalent=="v" && pasteMenu?.keyEquivalentModifierMask==[.command,.option,.shift] &&
          editItems.contains(where:{$0.action==#selector(AppDelegate.copyCurrentLine)}) &&
          editItems.contains(where:{$0.action==#selector(AppDelegate.moveSelectedLinesUp)}) &&
          editItems.contains(where:{$0.action==#selector(AppDelegate.moveSelectedLinesDown)}),
          "AppKit presents matching-style paste and the three line commands")
  qaDocumentPasteboard.clearContents()
  qaDocumentPasteboard.setString("<b>HTML 不应被插入</b>",forType:.html)
  qaDocumentPasteboard.setString("纯文本\n  子项  ",forType:.string)
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'navigateLine',line:2,column:3});")
  owner.pasteMatchingStyle()
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('子项')")
  let plain="\u{feff}# 测试\r\n  纯文本\r\n    子项  \r\n尾部  \n"
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==plain,
          "AppKit clipboard extracts plain text and retains the existing multiline indent behavior")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'navigateLine',line:3,column:2});")
  owner.copyCurrentLine()
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('子项')")
  for _ in 0..<30{
   if qaDocumentPasteboard.data(forType:.string)==Data("    子项  \r\n".utf8){break}
   await qaPause()
  }
  qaCheck(qaDocumentPasteboard.data(forType:.string)==Data("    子项  \r\n".utf8),
          "the native copy line command puts the original line ending on the clipboard")
  owner.moveSelectedLinesUp()
  try await qaWait(owner,"window.mokune.snapshot().text.indexOf('子项')<window.mokune.snapshot().text.indexOf('纯文本')")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)=="\u{feff}# 测试\r\n    子项  \r\n  纯文本\r\n尾部  \n",
          "the native move command preserves CRLF and trailing spaces")
  owner.moveSelectedLinesDown()
  try await qaWait(owner,"window.mokune.snapshot().text.indexOf('子项')>window.mokune.snapshot().text.indexOf('纯文本')")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==plain,
          "moving down returns the line without changing its raw bytes")
  let beforeDuplicate = try await qaJS(owner,"JSON.stringify(window.mokune.snapshot().selection)") as? String
  owner.duplicateLinesUp()
  try await qaWait(owner,"window.mokune.snapshot().text.split('子项').length===3")
  qaCheck((try await qaJS(owner,"JSON.stringify(window.mokune.snapshot().selection)") as? String)==beforeDuplicate,
          "duplicate above leaves the caret in the new upper copy")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'undo'});")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==plain,
          "native duplicate above undoes without changing mixed line endings")
  owner.duplicateLinesDown()
  try await qaWait(owner,"window.mokune.snapshot().text.split('子项').length===3")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)=="\u{feff}# 测试\r\n  纯文本\r\n    子项  \r\n    子项  \r\n尾部  \n",
          "native duplicate line retains CRLF, whitespace and the original last-line format")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'undo'});")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==plain,
          "native duplicate operation undoes in one step")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'navigateLine',line:4,column:2});window.mokune.receive({type:'action',action:'find'});")
  try await qaWait(owner,"!!document.querySelector('.document-search-panel')")
  _ = try await qaJS(owner,"var field=document.querySelector('.document-search-panel [name=search]');field.value='子项';field.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.document-search-panel [name=next]').click();")
  try await qaWait(owner,"window.mokune.snapshot().selection.ranges[0].head!==window.mokune.snapshot().selection.ranges[0].anchor")
  _ = try await qaJS(owner,"document.querySelector('.document-search-panel [name=close]').click()")
  qaCheck((try await qaJS(owner,"document.querySelector('#position').textContent") as? String)=="4:2",
          "native search close restores the caret that opened the panel")
  let markdown="\u{feff}**粗体**\r\n[链接](笔记.md)\n尾部"
  owner.send(["type":"load","tabID":protected.id,"raw":markdown,"hasPath":true,"name":"protected.md","replace":true])
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('笔记.md')")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'navigateLine',line:1,column:1});")
  let selected=try await qaJS(owner,"""
   document.querySelector('.cm-content').dispatchEvent(new KeyboardEvent('keydown',
    {key:'ArrowDown',code:'ArrowDown',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}));
   window.mokune.snapshot().selection.ranges[0].head;
   """) as? Int
  qaCheck(selected==(markdown.dropFirst().replacingOccurrences(of:"\r\n",with:"\n").utf16.count),
          "WebKit selects the rendered Markdown text with native document navigation")
  for _ in 0..<30 {if owner.hasMarkdownSelection{break};await qaPause()}
  let event=NSEvent.mouseEvent(with:.rightMouseDown,location:.zero,modifierFlags:[],timestamp:0,windowNumber:owner.window.windowNumber,context:nil,eventNumber:1,clickCount:1,pressure:1)!
  let menu=NSMenu()
  let originalCopy=NSMenuItem(title:"复制",action:#selector(NSText.copy(_:)),keyEquivalent:"")
  menu.addItem(originalCopy)
  owner.webView.willOpenMenu(menu,with:event)
  let copyItem=menu.items.first{$0.action==#selector(AppDelegate.copySelectionMarkdown)}
  qaCheck(menu.items.first===originalCopy && copyItem != nil,
          "editor context menu appends Markdown copy without removing the standard copy item")
  NSApp.sendAction(copyItem!.action!,to:copyItem!.target,from:copyItem!)
  let expectedCopy=Data(markdown.dropFirst().utf8)
  for _ in 0..<30 {if qaDocumentPasteboard.data(forType:.string)==expectedCopy{break};await qaPause()}
  qaCheck(qaDocumentPasteboard.data(forType:.string)==expectedCopy,
          "native contextual copy writes the exact Markdown markers and mixed CRLF/LF")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'navigateLine',line:1,column:1});")
  for _ in 0..<30 {if !owner.hasMarkdownSelection{break};await qaPause()}
  let ordinaryMenu=NSMenu()
  ordinaryMenu.addItem(NSMenuItem(title:"粘贴",action:#selector(NSText.paste(_:)),keyEquivalent:""))
  owner.webView.willOpenMenu(ordinaryMenu,with:event)
  qaCheck(ordinaryMenu.items.count==1,"ordinary context menus are unchanged when the Markdown selection is empty")
  try JSONSerialization.data(withJSONObject:["passed":true,"engine":"AppKit / WKWebView","checks":48],options:.prettyPrinted).write(to:URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("output/interface-polish-app-checks.json"))
  UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa")
  print("Native interface polish checks passed");exit(0)
 }catch{fputs("Native interface QA: \(error)\n",stderr);exit(1)}
}}
let app=NSApplication.shared;app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
DispatchQueue.main.asyncAfter(deadline:.now()+90){fputs("Native interface QA timed out\n",stderr);exit(1)}
app.run()
