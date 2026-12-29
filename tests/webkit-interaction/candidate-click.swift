import AppKit
import Carbon
import WebKit

// Opt-in desktop acceptance test. Send events to the real AppKit windows in
// this process, and restore the previous input source even on a failed check.
extension Probe {
 @MainActor func checkCandidateClick() async throws -> [String] {
  var checks:[String]=[]
  func require(_ condition:Bool,_ message:String)throws{
   guard condition else{throw NSError(domain:message,code:1)}
  }
  func pause(_ ms:UInt64=120)async throws{try await Task.sleep(nanoseconds:ms*1_000_000)}
  func sourceID(_ source:TISInputSource)->String {
   guard let value=TISGetInputSourceProperty(source,kTISPropertyInputSourceID) else{return ""}
   return Unmanaged<CFString>.fromOpaque(value).takeUnretainedValue() as String
  }
  let front=NSWorkspace.shared.frontmostApplication
  guard let original=TISCopyCurrentKeyboardInputSource()?.takeRetainedValue() else{throw NSError(domain:"No active input source",code:1)}
  let useCurrent=ProcessInfo.processInfo.environment["MOKUNE_QA_CURRENT_PINYIN"]=="1"
  let multi=ProcessInfo.processInfo.environment["MOKUNE_QA_MULTI_CLICK"]=="multi"
  let target=useCurrent ? sourceID(original) : "com.apple.inputmethod.SCIM.ITABC"
  let external=target=="com.tencent.inputmethod.wetype.pinyin"
  try require(external || target=="com.apple.inputmethod.SCIM.ITABC","Select Simplified Pinyin or WeType first")
  defer{
   window.orderOut(nil)
   if app.isActive,front?.processIdentifier != ProcessInfo.processInfo.processIdentifier{front?.activate(options:[])}
   if target != sourceID(original) {TISSelectInputSource(original)}
  }
  app.activate(ignoringOtherApps:true)
  window.makeKeyAndOrderFront(nil)
  window.makeFirstResponder(web)
  try await pause(350)
  if target != sourceID(original) {
   let sources=TISCreateInputSourceList([kTISPropertyInputSourceIsSelectCapable:true] as CFDictionary,false).takeRetainedValue() as NSArray
   guard let pinyin=(sources as? [TISInputSource])?.first(where:{sourceID($0)==target}) else{throw NSError(domain:"Simplified Pinyin is not enabled",code:1)}
   try require(TISSelectInputSource(pinyin)==noErr,"Cannot select Simplified Pinyin")
  }
  let initial=multi ? "标题 标题 标题" : "甲乙"
  _ = try await javascript("""
   window.mokune.receive({type:'load',raw:'\(initial)',tabID:'click-test',name:'候选点选测试.md',replace:true});
   window.mokune.receive({type:'action',action:'navigateLine',line:1,column:\(multi ? 5 : 2)});
   document.querySelector('.cm-content').focus();
   if(\(multi))document.querySelector('.cm-content').dispatchEvent(new KeyboardEvent('keydown',
    {bubbles:true,cancelable:true,metaKey:true,shiftKey:true,key:'l',code:'KeyL'}));
  """)
  try await pause(250)
  func key(_ text:String,_ code:UInt16,_ flags:NSEvent.ModifierFlags=[]) async throws {
   for type in [NSEvent.EventType.keyDown,.keyUp] {
    let event=NSEvent.keyEvent(with:type,location:.zero,modifierFlags:flags,timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:window.windowNumber,context:nil,characters:text,charactersIgnoringModifiers:text,isARepeat:false,keyCode:code)!
    window.sendEvent(event)
   }
   try await pause()
  }
  func check(_ js:String,_ message:String)async throws{
   let result=try await javascript(js) as? Bool
   print("Fixture state:",try await javascript("JSON.stringify({raw:window.mokune.snapshot().raw,marked:window.mokune.snapshot().composing,selection:window.mokune.snapshot().selection})") ?? "")
   try require(result==true,message);checks.append(message);print("PASS:",message)
  }
  func exact(_ text:String,_ offsets:[Int])->String{
   """
   (s=>s.raw==='\(text)' && s.selection.main===\(multi ? 1 : 0) && s.selection.ranges.length===\(offsets.count)
    && s.selection.ranges.every((r,i)=>r.anchor===r.head && r.head===\(offsets)[i]))(window.mokune.snapshot())
   """
  }
  if !useCurrent {(window.firstResponder as? NSView)?.inputContext?.selectedKeyboardInputSource=target}
  try await pause(350)
  try require(sourceID(TISCopyCurrentKeyboardInputSource().takeRetainedValue())==target,"Input source changed")
  print("Testing input source:",target)
  let mainWindowNumber=window.windowNumber
  let committed=multi ? "你好 你好 你好" : "甲你好乙"
  let afterCommit=exact(committed,multi ? [2,5,8] : [3])
  let afterDeletion=multi ? exact("  ",[0,1,2]) : exact("甲乙",[1])
  if multi {
   try await check("((s)=>s.main===1&&s.ranges.map(r=>r.anchor+'-'+r.head).join(',')==='0-2,3-5,6-8')(window.mokune.snapshot().selection)",
                   "1. Three selected words with the second as primary")
  }else{try await check(exact("甲乙",[1]),"1. Caret between the two unchanged surrounding characters")}
  print("Type nihao in the focused window, then click 你好.")
  let marked="window.mokune.snapshot().composing && window.mokune.snapshot().raw.replace(/[ '’]/g,'')==='\(multi ? "标题nihao标题" : "甲nihao乙")'"
  for _ in 0..<450 {
   try require(app.isActive,"Test window lost focus before typing")
   if try await javascript(marked) as? Bool==true{break}
   try await pause(100)
  }
  try await check(marked,"2. Pinyin owns the live composition")
  try await pause(250)
  let owners=external ? NSRunningApplication.runningApplications(withBundleIdentifier:"com.tencent.inputmethod.wetype").map(\.processIdentifier) : [ProcessInfo.processInfo.processIdentifier]
  func candidates()->[(Int,CGRect)]{
   let ws=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],0) as? [[String:Any]] ?? []
   return ws.compactMap{item in
    guard let pid=item[kCGWindowOwnerPID as String] as? Int32,owners.contains(pid),
          let id=item[kCGWindowNumber as String] as? Int,id != mainWindowNumber,
          let bounds=item[kCGWindowBounds as String] as? NSDictionary,
          let rect=CGRect(dictionaryRepresentation:bounds),rect.width>110,rect.width<1000,rect.height>=20,rect.height<600 else{return nil}
    return (id,rect)
   }
  }
  print("Waiting for the candidate popup")
  for _ in 0..<80 {if !candidates().isEmpty{break};try require(app.isActive,"Test window lost focus");try await pause(100)}
  guard let (number,bounds)=candidates().first else{throw NSError(domain:"No visible Pinyin candidate window",code:1)}
  print("Candidate panel bounds:",Int(bounds.minX),Int(bounds.minY),Int(bounds.width),Int(bounds.height))
  var observedClick=false,unexpectedInput=false
  // Apple's panel is local. A click on a separate IME is observed by the
  // external mouse driver. Verify the trusted WebKit commit here, and reject
  // keyboard confirmation or a click on the document instead of the panel.
  let monitor=NSEvent.addLocalMonitorForEvents(matching:[.leftMouseDown,.keyDown]) { event in
   if event.type == .keyDown {unexpectedInput=true}
   else if event.windowNumber==number {observedClick=true}
   else if event.windowNumber==mainWindowNumber {unexpectedInput=true}
   return event
  }
  defer { if let monitor {NSEvent.removeMonitor(monitor)} }
  print("READY FOR MOUSE: click 你好 in the candidate panel")
  let deadline=ProcessInfo.processInfo.systemUptime+40
  while try await javascript("window.mokune.snapshot().composing") as? Bool==true {
   try require(app.isActive,"Test window lost focus during candidate selection")
   try require(ProcessInfo.processInfo.systemUptime<deadline,"Timed out waiting for the candidate click")
   try await pause(20)
  }
  try require(!unexpectedInput,"Unexpected key or document click during the candidate choice")
  if !external {try require(observedClick,"A pointer click inside the real candidate panel is required")}
  try await check("window.mokune.diagnostics().inputEvents.some(e=>e.trusted && e.type==='compositionend')",
                  external ? "3. Trusted external IME commit without keyboard confirmation" : "3. Native panel mouse-down and trusted IME commit")
  try await check("!window.mokune.snapshot().composing && "+afterCommit,"4. Commit 你好 and leave the caret immediately after it")
  if !external {
   for _ in 0..<15 {if !candidates().contains(where:{$0.0==number}){break};try await pause(20)}
   try require(!candidates().contains{$0.0==number},"Candidate window should dismiss after the click")
  }
  // WeType reuses its window for predictions. Check the actual insertion
  // point in the focused DOM independently of CodeMirror's model.
  try await pause(120)
  try await check("""
   (() => {
    const root=document.querySelector('.cm-content'),s=document.getSelection();
    if(document.activeElement!==root||!s?.isCollapsed||!root.contains(s.focusNode))return false;
    const r=document.createRange();r.selectNodeContents(root);r.setEnd(s.focusNode,s.focusOffset);
    return r.toString()==='\(multi ? "你好 你好" : "甲你好")' && root.innerText.trim()==='\(committed)';
   })()
  ""","5. Focused DOM caret agrees with the model after the commit")
  if external {try await pause(1000)}
  try await key("\u{7f}",51)
  try await check(multi ? exact("你 你 你",[1,3,5]) : exact("甲你乙",[2]),"6. Backspace removes 好 and places the caret after 你")
  func undo() async throws{_ = try await javascript("window.mokune.receive({type:'action',action:'undo'});");try await pause()}
  try await undo()
  try await check(afterCommit,"7. Undo restores the clicked candidate and exact caret")
  try await key("\u{7f}",51,[.option])
  try await check(afterDeletion,"8. Option Backspace removes the word and leaves the caret at its start")
  try await undo()
  try await check(afterCommit,"9. Word undo restores both characters and the commit caret")
  _ = try await javascript("window.mokune.receive({type:'action',action:'redo'});")
  try await check(afterDeletion,"10. Redo returns to the deletion caret")
  if ProcessInfo.processInfo.environment["MOKUNE_QA_CANCEL"]=="1"{
   try await undo()
   try await check(afterCommit,"11. The earlier word deletion is available to redo")
   window.title="取消验收 — 输入 ni 后按 Esc"
   let composing="window.mokune.snapshot().composing"
   let cancelledDeadline=ProcessInfo.processInfo.systemUptime+30
   for active in [true,false]{
    while try await javascript(composing) as? Bool != active{
     try require(app.isActive,"Focus left the disposable test window")
     try require(ProcessInfo.processInfo.systemUptime<cancelledDeadline,"Timed out waiting for ni and Escape")
     try await pause(30)
    }
    if active{
     try await check("window.mokune.snapshot().raw.includes('n')","12. New marked pinyin at the restored caret")
    }
   }
   try await check(afterCommit,"13. Escape restores the committed text and exact caret")
   _ = try await javascript("window.mokune.receive({type:'action',action:'redo'});")
   try await check(afterDeletion,"14. Cancelling a real candidate preserves redo")
   try await undo()
   try await check(afterCommit,"15. Undo after cancellation returns to the clicked candidate")
  }
  return checks
 }
}
