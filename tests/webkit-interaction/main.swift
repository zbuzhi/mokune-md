import AppKit
import WebKit
setbuf(stdout,nil)
let app=NSApplication.shared
let clickQA=ProcessInfo.processInfo.environment["MOKUNE_QA_CANDIDATE_CLICK"]=="1"
app.setActivationPolicy(clickQA ? .regular : .accessory)
final class Probe: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
 let root=URL(fileURLWithPath:ProcessInfo.processInfo.environment["MOKUNE_QA_ROOT"] ?? FileManager.default.currentDirectoryPath)
 var window:NSWindow!
 var web:WKWebView!
 func start(){
  let config=WKWebViewConfiguration()
  config.websiteDataStore = .nonPersistent()
  config.userContentController.add(self,name:"mokune")
  config.userContentController.addUserScript(WKUserScript(source:"localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));window.__messages=[];",injectionTime:.atDocumentStart,forMainFrameOnly:true))
  web=WKWebView(frame:NSRect(x:0,y:0,width:1100,height:1000),configuration:config)
  window=NSWindow(contentRect:web.frame,styleMask:[.titled],backing:.buffered,defer:false);window.contentView=web
  if clickQA {
   window.title="拼音候选点选验收"
   window.collectionBehavior = [.moveToActiveSpace]
   if let screen=NSScreen.screens.first {
    let available=screen.visibleFrame.insetBy(dx:24,dy:24)
    let width=min(window.frame.width,available.width),height=min(window.frame.height,available.height)
    window.setFrame(NSRect(x:available.midX-width/2,y:available.midY-height/2,width:width,height:height),display:false)
   }
  } else if ProcessInfo.processInfo.environment["MOKUNE_QA_ACTIVE_IME"] != "1" {
   window.ignoresMouseEvents=true
   window.setFrameOrigin(NSPoint(x:-10000,y:-10000))
  }
  web.navigationDelegate=self
  window.makeKeyAndOrderFront(nil)
  web.loadFileURL(root.appendingPathComponent("dist/web/index.html"),allowingReadAccessTo:root)
 }
 func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage){
  guard let value=message.body as? [String:Any] else{return}
  if value["command"] as? String == "openDocumentLink"{print("Native bridge link: \(value["reference"] ?? "")")}
 }
 @MainActor func javascript(_ script:String) async throws -> Any? {
  try await withCheckedThrowingContinuation { continuation in
   web.evaluateJavaScript(script) { value,error in
    if let error{continuation.resume(throwing:error)}else{continuation.resume(returning:value)}
   }
  }
 }
 @MainActor func checkNativeInputAndAccessibility() async throws -> [String] {
  let initial="# Native read and write\r\n\r\n候选与 VoiceOver  \n"
  let encoded=try String(decoding:JSONEncoder().encode(initial),as:UTF8.self)
  _ = try await javascript("""
  window.mokune.receive({type:'load',raw:\(encoded),tabID:'native-ax',name:'辅助功能测试.md',replace:true,position:{anchor:0,head:0,sourceMode:false}});
  window.mokune.receive({type:'action',action:'navigateLine',line:3,column:2});
  document.querySelector('.cm-content').focus();
  """)
  window.makeFirstResponder(web)
  var checks:[String]=[]
  if let children=web.accessibilityChildren(),!children.isEmpty{
   checks.append("AppKit exposes WebKit accessibility children")
  }
  let context=(window.firstResponder as? NSView)?.inputContext ?? web.inputContext
  guard let client=context?.client ?? (window.firstResponder as? NSTextInputClient) ?? (web as? NSTextInputClient) else{
   print("SKIP: WebKit did not expose a native text input client in this window")
   return checks
  }
  // An unfocused WebKit view immediately commits marked text. Give the
  // test view time to acquire focus before sending any composition events.
  window.makeKey()
  for _ in 0..<20 {
   try await Task.sleep(nanoseconds:30_000_000)
   if try await javascript("document.hasFocus() && window.mokune.diagnostics().hasFocus") as? Bool == true {break}
  }
  let range=NSRange(location:NSNotFound,length:0)
  client.setMarkedText("ni",selectedRange:NSRange(location:2,length:0),replacementRange:range)
  try await Task.sleep(nanoseconds:220_000_000)
  let marked=try await javascript("window.mokune.diagnostics().composing && window.mokune.diagnostics().inputEvents.some(event=>event.type==='compositionstart'&&event.trusted)") as? Bool
  guard marked==true else {
   print("SKIP: WebKit did not accept native marked text in this window")
   return checks
  }
  client.setMarkedText("n",selectedRange:NSRange(location:1,length:0),replacementRange:range)
  try await Task.sleep(nanoseconds:140_000_000)
  guard (try await javascript("window.mokune.snapshot().raw.includes('候n选') && window.mokune.snapshot().composing") as? Bool)==true else{
   throw NSError(domain:"Marked backspace changed text outside the pinyin",code:1)
  }
  client.setMarkedText("妮",selectedRange:NSRange(location:1,length:0),replacementRange:range)
  try await Task.sleep(nanoseconds:140_000_000)
  guard (try await javascript("window.mokune.snapshot().raw.includes('候妮选') && window.mokune.snapshot().composing") as? Bool)==true else{
   throw NSError(domain:"Candidate replacement failed",code:1)
  }
  _ = try await javascript("window.mokune.receive({type:'action',action:'source'})")
  if (try await javascript("window.mokune.snapshot().sourceMode") as? Bool)==true{
   throw NSError(domain:"Source mode changed during native marked text",code:1)
  }
  client.insertText("你",replacementRange:range)
  try await Task.sleep(nanoseconds:220_000_000)
  guard (try await javascript("window.mokune.snapshot().raw.includes('候你选')&&!window.mokune.diagnostics().composing") as? Bool)==true else{
   throw NSError(domain:"Native marked text did not commit at the original caret",code:1)
  }
  let restored=try await javascript("""
  (()=>{const original=window.mokune.snapshot(),el=document.querySelector('.cm-content');
   el.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',code:'Backspace',altKey:true,bubbles:true,cancelable:true}));
   if(window.mokune.snapshot().raw===original.raw)return false;
   window.mokune.receive({type:'action',action:'undo'});
   const after=window.mokune.snapshot();
   return after.raw===original.raw && JSON.stringify(after.selection)===JSON.stringify(original.selection);
  })()
  """) as? Bool
  guard restored==true else{throw NSError(domain:"Undo did not restore the native commit and caret",code:1)}
  checks.append("Trusted NSTextInputClient pinyin shortening, candidate replacement, commit, word deletion and exact undo caret")
  client.setMarkedText("hao",selectedRange:NSRange(location:3,length:0),replacementRange:range)
  try await Task.sleep(nanoseconds:140_000_000)
  guard (try await javascript("window.mokune.snapshot().composing && window.mokune.snapshot().raw.includes('你hao选')") as? Bool)==true else{
   throw NSError(domain:"Second marked text did not start at the undo caret",code:1)
  }
  client.setMarkedText("",selectedRange:NSRange(location:0,length:0),replacementRange:range)
  try await Task.sleep(nanoseconds:220_000_000)
  let preserved=try await javascript("""
  (()=>{const editor=window.mokune,original=editor.snapshot();
   if(original.composing||!original.raw.includes('候你选'))return false;
   editor.receive({type:'action',action:'redo'});
   if(editor.snapshot().raw===original.raw)return false;
   editor.receive({type:'action',action:'undo'});
   const after=editor.snapshot();
   return after.raw===original.raw && JSON.stringify(after.selection)===JSON.stringify(original.selection);
  })()
  """) as? Bool
  guard preserved==true else{throw NSError(domain:"IME cancellation damaged redo or the commit caret",code:1)}
  checks.append("Cancelling native marked text preserves the previous redo and undo caret")
  return checks
 }
 // Deliver events only to this disposable window. The selected system input
 // source and the user's documents are never changed by this probe.
 @MainActor func checkActiveInputMethod() async throws -> [String] {
  guard ProcessInfo.processInfo.environment["MOKUNE_QA_ACTIVE_IME"]=="1" else{return []}
  let previous=NSWorkspace.shared.frontmostApplication
  app.activate(ignoringOtherApps:true)
  window.makeKeyAndOrderFront(nil)
  defer {
   window.orderOut(nil)
   if app.isActive,previous?.processIdentifier != ProcessInfo.processInfo.processIdentifier {
    previous?.activate(options:[])
   }
  }
  try await Task.sleep(nanoseconds:350_000_000)
  window.makeFirstResponder(web)
  _ = try await javascript("""
  window.mokune.receive({type:'load',tabID:'ime-delete',name:'输入测试.md',raw:'甲乙',replace:true});
  window.mokune.receive({type:'action',action:'navigateLine',line:1,column:2});
  document.querySelector('.cm-content').focus();
  """)
  let context=(window.firstResponder as? NSView)?.inputContext
  print("IME probe: key=\(window.isKeyWindow), active=\(app.isActive), source=\(context?.selectedKeyboardInputSource ?? "unavailable")")
  func key(_ text:String,_ code:UInt16,_ flags:NSEvent.ModifierFlags=[]) async throws {
   for type in [NSEvent.EventType.keyDown,.keyUp] {
    let event=NSEvent.keyEvent(with:type,location:.zero,modifierFlags:flags,timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:window.windowNumber,context:nil,characters:text,charactersIgnoringModifiers:text,isARepeat:false,keyCode:code)!
    if CGPreflightPostEventAccess(), let event=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:type == .keyDown) {
     event.flags=CGEventFlags(rawValue:UInt64(flags.rawValue))
     event.postToPid(ProcessInfo.processInfo.processIdentifier)
    } else {
     window.sendEvent(event)
    }
   }
   try await Task.sleep(nanoseconds:180_000_000)
  }
  func check(_ condition:String,_ message:String) async throws {
   guard try await javascript(condition) as? Bool==true else{throw NSError(domain:message,code:1)}
  }
  try await key("n",45);try await key("i",34)
  guard try await javascript("window.mokune.snapshot().composing") as? Bool==true else{
   print("Active input source did not start marked text in the test window; checking the native marked-text protocol")
   return try await checkNativeInputAndAccessibility()
  }
  try await key("\u{7f}",51)
  try await check("window.mokune.snapshot().composing && window.mokune.snapshot().raw==='甲n乙'","Candidate backspace must shorten the pinyin without deleting neighboring text")
  try await key("i",34);try await key(" ",49)
  try await check("!window.mokune.snapshot().composing && /^甲[\\p{Script=Han}]+乙$/u.test(window.mokune.snapshot().raw)","Space must commit the selected Chinese candidate")
  _ = try await javascript("window.committedIME=window.mokune.snapshot();")
  try await check("window.committedIME.selection.ranges[0].head===window.committedIME.raw.length-1","IME commits at the original insertion point")
  try await key("\u{7f}",51,[.option])
  try await check("window.mokune.snapshot().raw.length<window.committedIME.raw.length && window.mokune.snapshot().raw.endsWith('乙')","Word deletion after native candidate commit")
  _ = try await javascript("window.mokune.receive({type:'action',action:'undo'});")
  try await check("window.mokune.snapshot().raw===window.committedIME.raw && JSON.stringify(window.mokune.snapshot().selection)===JSON.stringify(window.committedIME.selection)","Undo must restore the committed candidate and caret")
  return ["Active macOS input method: shortened pinyin, selected candidate with Space, deleted by word and restored the commit caret"]
 }
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
  Task { @MainActor in
   do {
    if ProcessInfo.processInfo.environment["MOKUNE_QA_CANDIDATE_CLICK"]=="1"{
     let checks=try await checkCandidateClick()
     print("Native Pinyin candidate click checks passed:",checks.count)
     exit(0)
    }
    let script=try String(contentsOf:root.appendingPathComponent("tests/webkit-interaction/checks.js"),encoding:.utf8)
    // Desktop keystrokes must not edit fixtures driven by scripted DOM events.
    let monitor=NSEvent.addLocalMonitorForEvents(matching:[.keyDown,.keyUp]) { event in
     event.window === self.window ? nil : event
    }
    let result:Any
    do {
     defer { if let monitor { NSEvent.removeMonitor(monitor) } }
     result=try await withCheckedThrowingContinuation { continuation in
      web.callAsyncJavaScript(script,arguments:["base":root.appendingPathComponent("output/").absoluteString],in:nil,in:.page){result in continuation.resume(with:result)}
     }
    }
    guard var report=result as? [String:Any] else{fatalError("Missing test report")}
    var native=try await checkNativeInputAndAccessibility()
    native += try await checkActiveInputMethod()
    report["nativeAccessibilityAndInput"]=native
    for check in native{print("PASS: "+check)}
    print("VoiceOver speech and physical system input-source validation require an interactive run.")
    try JSONSerialization.data(withJSONObject:report,options:[.prettyPrinted,.sortedKeys]).write(to:root.appendingPathComponent("output/webkit-interaction-checks.json"))
    print("Native WebKit interaction checks passed: \((report["checks"] as? [String])?.count ?? 0)");exit(0)
   } catch {fputs("WebKit interaction failed: \(error)\n",stderr);exit(1)}
  }
 }
}
let probe=Probe();probe.start()
DispatchQueue.main.asyncAfter(deadline:.now()+(clickQA ? 900 : 90)){fputs("WebKit interaction timed out\n",stderr);exit(1)}
app.run()
