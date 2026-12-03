import AppKit
import WebKit
let app=NSApplication.shared
app.setActivationPolicy(.accessory)
final class Probe: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
 let root=URL(fileURLWithPath:FileManager.default.currentDirectoryPath)
 var window:NSWindow!
 var web:WKWebView!
 func start(){
  let config=WKWebViewConfiguration()
  config.userContentController.add(self,name:"mokune")
  config.userContentController.addUserScript(WKUserScript(source:"localStorage.setItem('mokune.settings',JSON.stringify({autoSave:false}));window.__messages=[];",injectionTime:.atDocumentStart,forMainFrameOnly:true))
  web=WKWebView(frame:NSRect(x:0,y:0,width:1100,height:1000),configuration:config)
  window=NSWindow(contentRect:web.frame,styleMask:[.titled],backing:.buffered,defer:false);window.contentView=web
  web.navigationDelegate=self
  window.orderFrontRegardless()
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
  guard let client=(window.firstResponder as? NSTextInputClient) ?? (web as? NSTextInputClient) else{return checks}
  let range=NSRange(location:NSNotFound,length:0)
  client.setMarkedText("ni",selectedRange:NSRange(location:2,length:0),replacementRange:range)
  try await Task.sleep(nanoseconds:220_000_000)
  let marked=try await javascript("window.mokune.diagnostics().composing && window.mokune.diagnostics().inputEvents.some(event=>event.type==='compositionstart'&&event.trusted)") as? Bool
  if marked==true {
   _ = try await javascript("window.mokune.receive({type:'action',action:'source'})")
   if (try await javascript("window.mokune.snapshot().sourceMode") as? Bool)==true{
    throw NSError(domain:"Source mode changed during native marked text",code:1)
   }
  }
  client.insertText("你",replacementRange:range)
  try await Task.sleep(nanoseconds:220_000_000)
  if marked==true {
   guard (try await javascript("window.mokune.snapshot().raw.includes('候你选')&&!window.mokune.diagnostics().composing") as? Bool)==true else{
    throw NSError(domain:"Native marked text did not commit at the original caret",code:1)
   }
   checks.append("Trusted NSTextInputClient marked text protects editor focus and commits at the original caret")
  }
  return checks
 }
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
  Task { @MainActor in
   do {
    let script=try String(contentsOf:root.appendingPathComponent("tests/webkit-interaction/checks.js"),encoding:.utf8)
    let result:Any = try await withCheckedThrowingContinuation { continuation in
     web.callAsyncJavaScript(script,arguments:["base":root.appendingPathComponent("output/").absoluteString],in:nil,in:.page){result in continuation.resume(with:result)}
    }
    guard var report=result as? [String:Any] else{fatalError("Missing test report")}
    let native=try await checkNativeInputAndAccessibility()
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
DispatchQueue.main.asyncAfter(deadline:.now()+90){fputs("WebKit interaction timed out\n",stderr);exit(1)}
app.run()
