setbuf(stdout,nil)
var qaCloseResponse:NSApplication.ModalResponse = .alertSecondButtonReturn
var qaExportTarget:URL?,qaRevealedExport:URL?
var qaExportSaveMessage:String?,qaExportClosePrompts=0
var qaExportCloseChoice:NSApplication.ModalResponse = .alertFirstButtonReturn
let qaExportPasteboard=NSPasteboard.withUniqueName()
let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1],isDirectory:true)
func qaCheck(_ value:Bool,_ message:String){guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
func qaPause()async{try? await Task.sleep(nanoseconds:100_000_000)}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any?{try await withCheckedThrowingContinuation{c in owner.webView.evaluateJavaScript(script){v,e in if let e=e{c.resume(throwing:e)}else{c.resume(returning:v)}}}}
@MainActor func qaWait(_ owner:AppDelegate,_ script:String)async throws{for _ in 0..<200{if try await qaJS(owner,script) as? Bool==true{return};await qaPause()};throw NSError(domain:"Writing QA: "+script,code:1)}
@MainActor func qaKey(_ owner:AppDelegate,_ chars:String,_ flags:NSEvent.ModifierFlags,_ code:UInt16)->NSEvent{NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:flags,timestamp:0,windowNumber:owner.window.windowNumber,context:nil,characters:chars,charactersIgnoringModifiers:chars,isARepeat:false,keyCode:code)!}
func searchHarnessReady(_ owner:AppDelegate){Task{@MainActor in
 do{
  let defaults=UserDefaults(suiteName:"local.mokune.search-qa")!;defaults.removePersistentDomain(forName:"local.mokune.search-qa")
  defaults.set(try JSONSerialization.data(withJSONObject:["quickOpen":"Mod-p","format.bold":"Mod-Alt-y"]),forKey:"Mokune.Keybindings")
  owner.installKeybindings();owner.publishKeybindings()
  qaCheck(owner.shortcutStore?.commands["Mod-p"]=="export"&&owner.shortcutStore?.commands["Mod-Control-o"]=="quickOpen","Cmd-P exports and quick-open keeps a conflict-free alternative")
  qaCheck(owner.shortcutStore?.commands["Mod-Alt-y"]=="format.bold","old quick-open preference migrates without clearing unrelated custom keys")
  let menus=NSApp.mainMenu!.items.compactMap{$0.submenu}.flatMap{$0.items}
  qaCheck(menus.contains{ $0.action == #selector(AppDelegate.showExport) && $0.keyEquivalent=="p" && $0.keyEquivalentModifierMask == .command },"real File menu displays Cmd-P for export")
  qaCheck(owner.shortcutStore?.commands["Mod-Shift-e"]=="exportPDF"&&owner.shortcutStore?.commands["Mod-Alt-Shift-e"]=="exportHTML","direct PDF and HTML shortcuts remain available")
  let raw="\u{feff}# Export\r\n\r\n中文 unsaved\n",document=DocumentSession(id:"export-qa");document.raw=raw;owner.documents=[document];owner.activateDocument(document);await qaPause()
  qaCheck(owner.handleShortcutEvent(qaKey(owner,"p",.command,35))==nil,"native Cmd-P is consumed once")
  try await qaWait(owner,"document.querySelector('#export-panel').open")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"export opens without saving or altering the active draft")
  owner.closeWindow();try await qaWait(owner,"!document.querySelector('#export-panel').open")
  qaCheck(owner.documents.count==1,"native Cmd-W closes export panel without closing the document")
  _ = try await qaJS(owner,"document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))")
  for _ in 0..<50{if owner.inputComposing{break};await qaPause()};_ = owner.handleShortcutEvent(qaKey(owner,"p",.command,35));await qaPause()
  qaCheck((try await qaJS(owner,"document.querySelector('#export-panel').open") as? Bool)==false,"Chinese candidates block the native export shortcut")
  _ = try await qaJS(owner,"document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
  for _ in 0..<50{if !owner.inputComposing{break};await qaPause()}
  owner.showExport();try await qaWait(owner,"document.querySelector('#export-panel').open");_ = try await qaJS(owner,"document.querySelector('#export-panel [data-cancel]').click()")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"cancel restores the editor with exact BOM and line endings")
  qaExportTarget=qaRoot.appendingPathComponent("导出 文件.html")
  owner.exportHTML()
  try await qaWait(owner,"!document.querySelector('#reveal-export').hidden")
  qaCheck(try String(contentsOf:qaExportTarget!,encoding:.utf8).contains("中文 unsaved"),"successful native write includes the captured draft and enables Finder")
  _ = try await qaJS(owner,"document.querySelector('#reveal-export').click()")
  for _ in 0..<50{if qaRevealedExport != nil{break};await qaPause()}
  qaCheck(qaRevealedExport == qaExportTarget,"Finder action uses the actual output selected in the save panel")
  qaCheck(qaExportSaveMessage?.contains(document.displayName+" · HTML")==true,"native destination confirmation identifies the source document and output")
  _ = try await qaJS(owner,"document.querySelector('#copy-export-path').click()")
  try await qaWait(owner,"document.querySelector('#export-status').textContent==='已复制导出路径'")
  let lastGood=qaExportTarget!
  qaCheck(qaExportPasteboard.string(forType:.string)==lastGood.path,"copy uses the native pasteboard with the actual Unicode and space-containing output path")

  let other=DocumentSession(id:"unrelated");other.raw="Other document";owner.documents.append(other);owner.publishTabs()
  document.dirty=true
  owner.beginExport(["exportID":"waiting","tabID":document.id])
  owner.closeTab(["id":other.id])
  qaCheck(qaExportClosePrompts==0 && owner.exportJob?.id=="waiting" && owner.documents.count==1,"closing a different tab does not interrupt the source export")
  owner.closeTab(["id":document.id])
  qaCheck(qaExportClosePrompts==1 && owner.exportJob?.id=="waiting" && owner.documents.contains{$0===document},"wait keeps both the exporting tab and its export")
  qaExportCloseChoice = .alertSecondButtonReturn
  owner.closeTab(["id":document.id])
  qaCheck(qaExportClosePrompts==2 && !owner.exportBusy && owner.documents.contains{$0===document} && document.raw==raw,"cancel stops the export and returns to the ordinary unsaved-close guard")
  qaCheck(owner.lastExportURL==lastGood,"cancel retains the last successful output")

  let protected=qaRoot.appendingPathComponent("existing.pdf")
  let original=Data("Existing destination bytes".utf8);try original.write(to:protected);qaExportTarget=protected
  owner.beginExport(["exportID":"pdf-cancel","tabID":document.id])
  owner.writeExport(["format":"pdf","html":"<meta name=\"mokune-paper\" content=\"letter-landscape\"><meta name=\"mokune-margin\" content=\"20\"><article>PDF cancellation</article>","exportID":"pdf-cancel"])
  qaCheck(owner.exportJob?.phase == .writing && qaExportSaveMessage?.contains("US Letter 横向 · 边距 20 mm")==true,"PDF destination confirmation displays live layout and reaches native rendering")
  owner.cancelExport("pdf-cancel")
  owner.beginExport(["exportID":"new-job","tabID":document.id])
  owner.writeExport(["format":"html","html":"<p>Stale attempt</p>","exportID":"pdf-cancel"])
  await qaPause()
  let targetBytes=try Data(contentsOf:protected)
  qaCheck(owner.exportJob?.id=="new-job" && targetBytes==original,"cancelling PDF rendering preserves an existing target and stale work cannot finish a newer task")
  owner.cancelExport("new-job");qaCheck(owner.lastExportURL==lastGood,"repeated cancellations preserve the last successful path")

  try FileManager.default.removeItem(at:lastGood)
  _ = try await qaJS(owner,"document.querySelector('#reveal-export').click()")
  try await qaWait(owner,"document.querySelector('#reveal-export').hidden && document.querySelector('#copy-export-path').hidden")
  qaCheck(owner.lastExportURL == nil,"a missing exported file clears the action")
  owner.setKeybindings(["id":"new-version","overrides":["export":"Mod-Alt-p","quickOpen":"Mod-p"]]);owner.installKeybindings()
  qaCheck(owner.shortcutStore?.commands["Mod-p"]=="quickOpen"&&owner.shortcutStore?.commands["Mod-Alt-p"]=="export","one-time migration preserves intentional customizations made after upgrade")
  defaults.removePersistentDomain(forName:"local.mokune.search-qa");print("Native export panel checks passed");exit(0)
 }catch{fputs("Native export QA failed: \(error)\n",stderr);exit(1)}
}}
let app=NSApplication.shared;app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
DispatchQueue.main.asyncAfter(deadline:.now()+120){fputs("Native writing QA timed out\n",stderr);exit(1)}
app.run()
