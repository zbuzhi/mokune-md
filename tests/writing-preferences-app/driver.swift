setbuf(stdout,nil)
var qaCloseResponse:NSApplication.ModalResponse = .alertSecondButtonReturn
let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1],isDirectory:true)
func qaCheck(_ value:Bool,_ message:String){guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
func qaPause()async{try? await Task.sleep(nanoseconds:100_000_000)}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any?{try await withCheckedThrowingContinuation{c in owner.webView.evaluateJavaScript(script){v,e in if let e=e{c.resume(throwing:e)}else{c.resume(returning:v)}}}}
@MainActor func qaWait(_ owner:AppDelegate,_ script:String)async throws{for _ in 0..<200{if try await qaJS(owner,script) as? Bool==true{return};await qaPause()};throw NSError(domain:"Writing QA: "+script,code:1)}
@MainActor func qaKey(_ owner:AppDelegate,_ chars:String,_ flags:NSEvent.ModifierFlags,_ code:UInt16)->NSEvent{NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:flags,timestamp:0,windowNumber:owner.window.windowNumber,context:nil,characters:chars,charactersIgnoringModifiers:chars,isARepeat:false,keyCode:code)!}
func searchHarnessReady(_ owner:AppDelegate){Task{@MainActor in
 do{
  UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa");owner.installKeybindings();owner.publishKeybindings()
  let root=qaRoot.appendingPathComponent("workspace");try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
  let raw="\u{feff}# Notes\r\n\r\n中文 This speling is here.  \r\n\n`speling`\r\n",document=DocumentSession(id:"writing")
  document.url=root.appendingPathComponent("writing.md");document.raw=raw;document.baseline=Data(raw.utf8);try document.baseline!.write(to:document.url!);owner.documents=[document];owner.workspace=WorkspaceDirectory(root:root);owner.activateDocument(document);await qaPause()
  qaCheck(owner.shortcutStore?.commands["Mod-Shift-f"]=="workspaceSearch"&&owner.shortcutStore?.commands["Mod-Alt-f"]=="workspaceSearch","shared native registry retains primary and compatibility global-search bindings")
  let formatMenu=NSApp.mainMenu!.items.compactMap{$0.submenu}.flatMap{$0.items}.first{($0.representedObject as? String)=="bold"}!
  owner.setKeybindings(["id":"qa-map","overrides":["format.bold":"Mod-Alt-y"]]);owner.publishKeybindings();await qaPause()
  qaCheck(formatMenu.keyEquivalent=="y"&&formatMenu.keyEquivalentModifierMask==[.command,.option],"custom binding updates the real format menu without changing its operation")
  owner.setKeybindings(["id":"qa-conflict","overrides":["format.bold":"Mod-p"]]);qaCheck(owner.shortcutStore?.commands["Mod-Alt-y"]=="format.bold"&&owner.shortcutStore?.commands["Mod-p"]=="export","native conflict validation rejects the entire update without stealing a command")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'source'});document.querySelector('.cm-content').focus();window.mokune.receive({type:'action',action:'navigateLine',line:3,column:8});")
  try await qaWait(owner,"window.mokune.snapshot().selection.ranges[0].head>0")
  qaCheck(owner.handleShortcutEvent(qaKey(owner,"b",.command,11))==nil,"moved old binding is consumed instead of reaching CodeMirror fallback")
  await qaPause();qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"inactive former formatting key cannot edit or delete document content")
  qaCheck(owner.handleShortcutEvent(qaKey(owner,"y",[.command,.option],16))==nil,"custom native key event is consumed once")
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('**')");owner.undoAction();try await qaWait(owner,"!window.mokune.snapshot().raw.includes('**')")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"new key executes formatting with exact BOM and mixed-EOL undo")
  owner.showPreferences();try await qaWait(owner,"document.querySelector('#preferences').open")
  _ = try await qaJS(owner,"document.querySelector('#keybinding-settings').open=true;var q=document.querySelector('[aria-label=\"筛选快捷键\"]');q.value='加粗';q.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-command=\"format.bold\"] .keybinding-current').click();")
  for _ in 0..<50{if owner.shortcutRecording{break};await qaPause()};qaCheck(owner.shortcutRecording,"recording is explicitly handed to the native event monitor")
  qaCheck(owner.handleShortcutEvent(qaKey(owner,"s",.command,1))==nil,"native recording captures menu shortcuts before Save can fire")
  try await qaWait(owner,"document.querySelector('.keybinding-status').textContent.includes('保存文稿')")
  qaCheck((try await qaJS(owner,"document.querySelector('[data-save-binding]').disabled") as? Bool)==true,"recorded conflicts are named and cannot be saved")
  _ = try await qaJS(owner,"document.querySelector('[data-conflict]').click()")
  try await qaWait(owner,"document.activeElement.closest('[data-command]')?.dataset.command==='save'")
  qaCheck((try await qaJS(owner,"document.querySelector('[data-save-binding]').disabled") as? Bool)==true,"jumping to a conflict reveals its owner without saving the rejected combination")
  _ = try await qaJS(owner,"document.querySelector('[data-recorder]').click()")
  for _ in 0..<50{if owner.shortcutRecording{break};await qaPause()}
  _ = owner.handleShortcutEvent(qaKey(owner,"Y",[.command,.option,.shift],16))
  try await qaWait(owner,"document.querySelector('[data-save-binding]').disabled===false")
  _ = try await qaJS(owner,"document.querySelector('[data-save-binding]').click()")
  try await qaWait(owner,"document.querySelector('.keybinding-status').textContent==='快捷键已更新'")
  qaCheck(owner.shortcutStore?.commands["Mod-Alt-Shift-y"]=="format.bold"&&formatMenu.keyEquivalentModifierMask==[.command,.option,.shift],"recorded key commits through the production bridge and synchronizes AppKit")
  _ = try await qaJS(owner,"document.querySelector('#preferences-close').click();window.mokune.receive({type:'shortcutCommand',commandID:'settings.export'})")
  try await qaWait(owner,"document.activeElement.dataset.preference==='exportPaper'")
  _ = try await qaJS(owner,"document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}))")
  try await qaWait(owner,"document.activeElement.dataset.preference==='exportOrientation'")
  qaCheck((try await qaJS(owner,"document.querySelector('#preferences').open") as? Bool)==true,"deep-linked settings and Tab navigation work in real WebKit")
  _ = try await qaJS(owner,"document.querySelector('#preferences-close').click()")
  owner.window.setContentSize(NSSize(width:880,height:600))
  owner.webView.pageZoom=2
  try await qaWait(owner,"document.querySelector('.statusbar').dataset.compact==='true'")
  _ = try await qaJS(owner,"document.querySelector('#status-details-toggle').click()")
  try await qaWait(owner,"!document.querySelector('#status-details').hidden && document.querySelector('#position').getBoundingClientRect().width>0")
  qaCheck((try await qaJS(owner,"document.querySelector('#save-status').getBoundingClientRect().width>0") as? Bool)==true,"200 percent WebKit zoom retains save state and exposes optional metadata")
  let toolbarBounds=try await qaJS(owner,"(() => {const toolbar=document.querySelector('.toolbar'),right=toolbar.getBoundingClientRect().right;return JSON.stringify({right,viewportWidth:innerWidth,actions:[...toolbar.querySelectorAll('button')].filter(button=>button.getBoundingClientRect().right>right+1).map(button=>button.id)})})()") as? String ?? ""
  qaCheck(toolbarBounds.contains("\"actions\":[]"),"200 percent WebKit zoom keeps every toolbar action in bounds: \(toolbarBounds)")
  owner.windowDidResignKey(Notification(name:NSWindow.didResignKeyNotification,object:owner.window))
  try await qaWait(owner,"document.body.classList.contains('window-inactive')")
  print("PASS: AppKit window key-state change reaches selection styling")
  owner.webView.pageZoom=1
  try await qaWait(owner,"document.querySelector('.statusbar').dataset.compact==='false'")
  owner.showPreferences();try await qaWait(owner,"document.querySelector('#preferences').open")
  let persisted=UserDefaults(suiteName:"local.mokune.search-qa")!.data(forKey:"Mokune.Keybindings")!,restored=try NativeShortcutStore(resource:owner.shortcutStore!.resource,overrides:JSONSerialization.jsonObject(with:persisted) as! [String:Any])
  qaCheck(restored.commands["Mod-Alt-Shift-y"]=="format.bold","native shortcut preferences restore from the same persistent data used at launch")
  _ = try await qaJS(owner,"document.querySelector('[aria-label=\"筛选快捷键\"]').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));")
  for _ in 0..<50{if owner.inputComposing{break};await qaPause()};_ = owner.handleShortcutEvent(qaKey(owner,"Y",[.command,.option,.shift],16));owner.closeTabs(["operation":"all","id":document.id]);await qaPause()
  qaCheck(owner.inputComposing&&owner.documents.count==1,"Chinese candidates block native shortcuts and close mutations")
  _ = try await qaJS(owner,"document.querySelector('[aria-label=\"筛选快捷键\"]').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));")
  for _ in 0..<50{if !owner.inputComposing{break};await qaPause()}
  _ = try await qaJS(owner,"document.querySelector('#preferences-close').click()")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"shortcut recording and candidate input leave the original document untouched")
  owner.showPreferences();_ = try await qaJS(owner,"document.querySelector('[data-preference=spellCheck]').click();document.querySelector('#preferences-close').click()")
  try await qaWait(owner,"document.querySelectorAll('.spelling-error').length===1")
  qaCheck((try await qaJS(owner,"document.querySelector('.spelling-error').textContent") as? String)=="speling","real local dictionary marks prose while ignoring identical inline-code text")
  _ = try await qaJS(owner,"document.querySelector('.spelling-error').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:500,clientY:250}));")
  try await qaWait(owner,"[...document.querySelectorAll('.spelling-menu button')].some(b=>b.textContent==='spelling')")
  _ = try await qaJS(owner,"[...document.querySelectorAll('.spelling-menu button')].find(b=>b.textContent==='spelling').click()")
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('This spelling is here')")
  owner.undoAction();try await qaWait(owner,"window.mokune.snapshot().raw.includes('This speling is here')")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"real spelling suggestion is one undoable source edit preserving Chinese, BOM and line endings")
  qaCheck(try Data(contentsOf:document.url!)==document.baseline!,"preferences, checking and undo do not write disk or enable automatic correction")
  try JSONSerialization.data(withJSONObject:["passed":true,"engine":"AppKit / WKWebView","checks":22],options:.prettyPrinted).write(to:URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("output/writing-preferences-app-checks.json"))
  UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa");print("Native writing preferences integration passed");exit(0)
 }catch{fputs("Native writing QA failed: \(error)\n",stderr);exit(1)}
}}
let app=NSApplication.shared;app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
DispatchQueue.main.asyncAfter(deadline:.now()+120){fputs("Native writing QA timed out\n",stderr);exit(1)}
app.run()
