setbuf(stdout,nil)
var qaCloseResponse:NSApplication.ModalResponse = .alertSecondButtonReturn
let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1],isDirectory:true)
func qaCheck(_ value:Bool,_ message:String){guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
func qaPause()async{try? await Task.sleep(nanoseconds:100_000_000)}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any?{try await withCheckedThrowingContinuation{c in owner.webView.evaluateJavaScript(script){v,e in if let e=e{c.resume(throwing:e)}else{c.resume(returning:v)}}}}
@MainActor func qaWait(_ owner:AppDelegate,_ script:String)async throws{for _ in 0..<150{if try await qaJS(owner,script) as? Bool==true{return};await qaPause()};throw NSError(domain:"Command discovery QA: "+script,code:1)}
func searchHarnessReady(_ owner:AppDelegate){Task{@MainActor in
 do{
  UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa")
  let menus=NSApp.mainMenu!.items.compactMap{$0.submenu},help=menus.first{$0.title=="帮助"}!,helpEntry=help.items.first{$0.action == #selector(AppDelegate.showHelp)}
  qaCheck(helpEntry?.keyEquivalent=="/"&&helpEntry?.keyEquivalentModifierMask==[.command,.shift]&&help.items.contains{$0.title=="输入诊断…"},"native Help menu adds the guide shortcut and keeps input diagnostics")
  let root=qaRoot.appendingPathComponent("workspace");try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
  let document=DocumentSession(id:"guide-test");document.url=root.appendingPathComponent("guide.md");document.raw="\u{feff}# Guide\r\n\r\n中文 words  \r\n";document.baseline=Data(document.raw!.utf8);try document.baseline!.write(to:document.url!);owner.documents=[document];owner.workspace=WorkspaceDirectory(root:root);owner.activateDocument(document);await qaPause()
  let lineMenu=menus.first{$0.title=="编辑"}?.items.first{$0.submenu?.title=="行操作"}?.submenu
  guard let entries=lineMenu?.items, let insert=entries.first(where:{$0.representedObject as? String=="insertLineAbove"}) else { throw NSError(domain:"Missing line menu",code:1) }
  qaCheck(entries.count==5 && entries.allSatisfy{$0.action == #selector(AppDelegate.performLineEdit(_:))},"five line commands are available in the native Edit menu")
  _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'navigateLine',line:1,column:2});document.querySelector('.cm-content').focus()")
  await qaPause()
  qaCheck(owner.validateMenuItem(insert),"focused document enables the native line menu")
  lineMenu?.performActionForItem(at:entries.firstIndex(of:insert)!)
  try await qaWait(owner,"window.mokune.snapshot().text.startsWith('\\n# Guide')")
  owner.undoAction()
  try await qaWait(owner,"window.mokune.snapshot().text.startsWith('# Guide')")
  owner.showHelp();try await qaWait(owner,"document.querySelector('#help-guide').open")
  qaCheck((try await qaJS(owner,"document.querySelectorAll('#help-guide details').length") as? Int)==8,"native help action opens the built-in offline topics")
  owner.showCommands();try await qaWait(owner,"document.querySelector('#utility-panel').open&&!document.querySelector('#help-guide').open")
  qaCheck(true,"native command action transitions from the guide to the palette without nested dialogs")
  _ = try await qaJS(owner,"var q=document.querySelector('#utility-input');q.value='cmd shift f';q.dispatchEvent(new Event('input',{bubbles:true}));")
  try await qaWait(owner,"document.querySelector('#utility-results strong')?.textContent.includes('全局查找')===true")
  _ = try await qaJS(owner,"document.querySelector('#utility-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))")
  try await qaWait(owner,"document.querySelector('#workspace-search').open&&!document.querySelector('#utility-panel').open")
  qaCheck(document.raw==String(decoding:document.baseline!,as:UTF8.self),"command shortcut search opens the existing workspace search without editing source")
  _ = try await qaJS(owner,"document.querySelector('#workspace-search [data-close]').click()")
  owner.showCommands();try await qaWait(owner,"document.querySelector('#utility-panel').open")
  _ = try await qaJS(owner,"var q=document.querySelector('#utility-input');q.value='粗体';q.dispatchEvent(new Event('input',{bubbles:true}));")
  try await qaWait(owner,"document.querySelector('#utility-results strong')?.textContent==='加粗'")
  _ = try await qaJS(owner,"document.querySelector('#utility-input').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));")
  try await qaWait(owner,"true");await qaPause();qaCheck(owner.composing,"palette composition reaches the native shortcut and close guard")
  let before=document.raw!;let format=NSMenuItem();format.representedObject="bold";owner.formatDocument(format);owner.showHelp();owner.closeTabs(["operation":"all","id":document.id]);await qaPause()
  let paletteStayedOpen=try await qaJS(owner,"document.querySelector('#utility-panel').open") as? Bool
  qaCheck(owner.documents.count==1&&document.raw==before&&paletteStayedOpen==true,"native formatting, Help and batch-close cannot consume a palette candidate")
  _ = try await qaJS(owner,"document.querySelector('#utility-input').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));")
  for _ in 0..<50{if !owner.composing{break};await qaPause()};qaCheck(!owner.composing,"palette candidate completion releases the native guard")
  _ = try await qaJS(owner,"document.querySelector('#utility-close').click();window.mokune.receive({type:'action',action:'reading'});")
  owner.showCommands();_ = try await qaJS(owner,"var q=document.querySelector('#utility-input');q.value='粗体';q.dispatchEvent(new Event('input',{bubbles:true}));")
  try await qaWait(owner,"document.querySelector('#utility-results [aria-disabled=true]')!==null")
  _ = try await qaJS(owner,"document.querySelector('#utility-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))")
  let readOnlyPaletteOpen=try await qaJS(owner,"document.querySelector('#utility-panel').open") as? Bool
  qaCheck(document.raw==before&&readOnlyPaletteOpen==true,"read-only commands explain unavailability and cannot mutate native document state")
  _ = try await qaJS(owner,"document.querySelector('#utility-close').click();window.mokune.receive({type:'action',action:'reading'});document.querySelector('#more-actions').click();document.querySelector('#common-actions [data-command=preferences]').click();")
  try await qaWait(owner,"document.querySelector('#preferences').open")
  qaCheck((try await qaJS(owner,"document.querySelector('#auto-save').checked") as? Bool)==false,"compact menu routes to real preferences with the existing autosave setting")
  _ = try await qaJS(owner,"document.querySelector('#preferences-close').click()")
  owner.showHelp();_ = try await qaJS(owner,"var q=document.querySelector('#help-guide input');q.value='表格';q.dispatchEvent(new Event('input',{bubbles:true}));q.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));")
  await qaPause();qaCheck(owner.composing,"guide composition also protects native actions")
  _ = try await qaJS(owner,"document.querySelector('#help-guide input').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));")
  for _ in 0..<50{if !owner.composing{break};await qaPause()}
  _ = try await qaJS(owner,"document.querySelector('[data-help-close]').click()")
  _ = try await qaJS(owner,"document.querySelector('.cm-content').focus();document.execCommand('insertText',false,'temporary-edit');")
  let edited=try await qaJS(owner,"window.mokune.snapshot().raw") as! String
  qaCheck(edited != before,"native panel shortcut check starts with an undoable document edit")
  owner.showHelp();try await qaWait(owner,"document.querySelector('#help-guide').open");owner.undoAction();await qaPause()
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==edited,"native Undo in guide search cannot undo the underlying document")
  _ = try await qaJS(owner,"document.querySelector('#help-guide input').focus();document.execCommand('insertText',false,'table');")
  owner.undoAction();try await qaWait(owner,"document.querySelector('#help-guide input').value===''")
  owner.redoAction();try await qaWait(owner,"document.querySelector('#help-guide input').value==='table'")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==edited,"native search-field Undo and Redo remain isolated from the document")
  owner.closeWindow();try await qaWait(owner,"!document.querySelector('#help-guide').open");owner.undoAction();try await qaWait(owner,"!window.mokune.snapshot().raw.includes('temporary-edit')")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==before&&owner.documents.count==1,"native Command-W closes the guide and document Undo remains available afterward")
  qaCheck(try Data(contentsOf:document.url!)==document.baseline!,"menus, searches and guidance leave disk bytes, BOM and mixed EOL untouched")
  try JSONSerialization.data(withJSONObject:["passed":true,"engine":"AppKit / WKWebView","checks":17],options:.prettyPrinted).write(to:URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("output/command-discovery-app-checks.json"))
  UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa")
  print("Native command discovery integration passed");exit(0)
 }catch{fputs("Native command discovery QA failed: \(error)\n",stderr);exit(1)}
}}
let app=NSApplication.shared;app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
DispatchQueue.main.asyncAfter(deadline:.now()+90){fputs("Native command discovery QA timed out\n",stderr);exit(1)}
app.run()
