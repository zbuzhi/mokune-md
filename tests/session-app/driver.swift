let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1])
var qaFailPrimaryWrite=false
let qaPhase=ProcessInfo.processInfo.arguments[2]
func qaCheck(_ value:Bool,_ message:String){guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
func qaPause()async{try? await Task.sleep(nanoseconds:500_000_000)}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any? {
    try await withCheckedThrowingContinuation{c in owner.webView.evaluateJavaScript(script){v,e in if let e=e{c.resume(throwing:e)}else{c.resume(returning:v)}}}
}
func sessionHarnessReady(_ owner:AppDelegate){Task{@MainActor in
 do{
 if qaPhase=="write" {
    let clipboard=NSPasteboard(name:NSPasteboard.Name("mokune-md-table-qa-"+UUID().uuidString));defer{clipboard.releaseGlobally()}
    let clipboardText="列一\t列二\r\n中文\t\"两行\n内容\""
    owner.copyTableText(["id":"qa-copy","text":clipboardText],to:clipboard)
    qaCheck(clipboard.string(forType:.string)==clipboardText,"native table copy preserves quoted TSV Unicode and line endings on private pasteboard")
    owner.composing=true;owner.copyTableText(["id":"qa-copy-blocked","text":"不得覆盖"],to:clipboard);owner.composing=false
    qaCheck(clipboard.string(forType:.string)==clipboardText,"composition guard preserves clipboard contents")
    owner.copyTableText(["id":"qa-copy-large","text":String(repeating:"x",count:1024*1024+1)],to:clipboard)
    qaCheck(clipboard.string(forType:.string)==clipboardText,"oversized copy leaves clipboard unchanged")
    let a=DocumentSession(id:"a"),b=DocumentSession(id:"b"),c=DocumentSession(id:"c")
    a.url=qaRoot.appendingPathComponent("A.md");a.raw="\u{FEFF}# A\r\n原文  \n";a.baseline=Data(a.raw!.utf8);try a.baseline!.write(to:a.url!)
    b.url=qaRoot.appendingPathComponent("B.md");b.baseline=Data("原始磁盘".utf8);try b.baseline!.write(to:b.url!);b.raw="\u{FEFF}# B\r\n\r\n"+Array(repeating:"会话恢复测试  \r\n",count:80).joined();b.dirty=true;b.position=ReadingState(["anchor":150,"head":150,"scroll":500.0,"sourceMode":true])
    c.raw="";c.name="空白.md";owner.documents=[a,b,c];owner.activateDocument(b);await qaPause()
    _ = try await qaJS(owner,"document.execCommand('insertText',false,'中文')");await qaPause();await qaPause()
    owner.persistRecoveries();try Data(owner.document.raw!.utf8).write(to:qaRoot.appendingPathComponent("expected.txt"))
    qaCheck(owner.document.raw!.contains("中文"),"native bridge records inserted Chinese draft")
    let archive=try SessionArchive.decode(Data(contentsOf:owner.sessionURL));qaCheck(archive.active=="b" && archive.tabs.map{$0.id}==["a","b","c"],"process one persists full tab order and active ID");exit(0)
 } else if qaPhase=="long-write" {
    let folder=qaRoot.lastPathComponent,large=String(repeating:"中文 checkpoint and UTF-8 test  \r\n",count:14500)
    owner.documents=(0..<30).map{index in
        let entry=DocumentSession(id:"\(folder)-\(index)")
        entry.name="文稿 \(index).md"
        entry.raw=index==17 ? "\u{feff}# 大文稿 \(folder)\r\n\r\n"+large : "# 草稿 \(folder) \(index)\r\n保留结尾  \n"
        entry.dirty=index%7==0 || index==17
        entry.pinned=index<3
        return entry
    }
    owner.activateDocument(owner.documents[17]);await qaPause()
    let gate=DispatchSemaphore(value:0)
    owner.sessionIO.async { _ = gate.wait(timeout:.now()+12) }
    owner.persistRecoveries(inBackground:true)
    let start=ProcessInfo.processInfo.systemUptime
    _ = try await qaJS(owner,"document.querySelector('.cm-content').focus();document.execCommand('insertText',false,'English ')")
    try await Task.sleep(nanoseconds:120_000_000)
    let input=try await qaJS(owner,"""
    (()=>{const editor=document.querySelector('.cm-content');
    editor.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'zhong'}));
    const composing=window.mokune.diagnostics().composing;
    editor.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'中文'}));
    return composing && window.mokune.snapshot().raw.includes('English ');})()
    """)
    let elapsed=(ProcessInfo.processInfo.systemUptime-start)*1000
    gate.signal()
    qaCheck(input as? Bool==true && elapsed<5000,"input and Chinese candidate events run while checkpoint I/O is blocked (\(Int(elapsed)) ms bridge round-trip)")
    for _ in 0..<12{await qaPause();if !owner.composing{break}}
    _ = try await qaJS(owner,"document.execCommand('insertText',false,'中文提交');")
    for _ in 0..<15{
        await qaPause()
        guard let data=try? Data(contentsOf:owner.recoveryURL),let archive=try? SessionArchive.decode(data) else{continue}
        if archive.tabs.first(where:{$0.id==owner.document.id}).map({String(decoding:$0.raw,as:UTF8.self).contains("中文提交")})==true{break}
    }
    let backup=try SessionArchive.decode(Data(contentsOf:owner.recoveryURL))
    let active=backup.tabs.first{$0.id==owner.document.id}
    qaCheck(backup.tabs.count==30 && active.map{String(decoding:$0.raw,as:UTF8.self).contains("中文提交")}==true,"latest asynchronous backup keeps the whole session and committed characters")
    qaCheck(owner.flushSessionBeforeTermination(),"final synchronous flush follows queued checkpoints")
    let primary=try SessionArchive.decode(Data(contentsOf:owner.sessionURL))
    qaCheck((primary.checkpoint ?? 0)>(backup.checkpoint ?? 0) && primary.active==owner.document.id,"termination writes the latest checkpoint after the writer queue")
    try active!.raw.write(to:qaRoot.appendingPathComponent("long-expected.txt"))
    exit(0)
 } else if qaPhase=="long-read" {
    qaCheck(owner.restorePreviousSession(),"fresh AppKit session restores a 30-tab archive")
    await qaPause()
    let folder=qaRoot.lastPathComponent,expected=try Data(contentsOf:qaRoot.appendingPathComponent("long-expected.txt"))
    qaCheck(owner.documents.map{$0.id}==(0..<30).map{"\(folder)-\($0)"} && owner.document.id=="\(folder)-17",
            "tab order and active window document belong to this instance only")
    qaCheck(owner.documents.prefix(3).allSatisfy{$0.pinned} && owner.documents[28].dirty &&
            owner.documents[28].raw=="# 草稿 \(folder) 28\r\n保留结尾  \n","pinned tabs and a background draft survive the restart")
    let visible=try await qaJS(owner,"window.mokune.snapshot().raw") as? String
    qaCheck(visible.map{Data($0.utf8)}==expected,"restarted WebKit restores the large draft byte-for-byte")
    exit(0)
 } else if qaPhase=="interrupted-write" {
    let first=DocumentSession(id:"moved"),second=DocumentSession(id:"missing")
    first.url=qaRoot.appendingPathComponent("Before.md")
    second.url=qaRoot.appendingPathComponent("Gone.md")
    first.baseline=Data("# 原文\r\n".utf8);try first.baseline!.write(to:first.url!)
    second.baseline=Data("# 旧内容".utf8);try second.baseline!.write(to:second.url!)
    first.raw="旧草稿";first.dirty=true
    second.raw="要移除的会话副本";second.dirty=true
    owner.documents=[first,second];owner.document=first
    owner.persistRecoveries()
    qaFailPrimaryWrite=true
    first.raw="\u{feff}# 更新的草稿\r\n保留空格  \n"
    owner.persistRecoveries()
    let older=try SessionArchive.decode(Data(contentsOf:owner.sessionURL))
    qaCheck(older.tabs[0].raw==Data("旧草稿".utf8),"simulated final primary write failure leaves the previous complete file intact")
    try FileManager.default.moveItem(at:first.url!,to:qaRoot.appendingPathComponent("After.md"))
    try FileManager.default.removeItem(at:second.url!)
    kill(getpid(),SIGKILL)
 } else if qaPhase=="interrupted-read" {
    qaCheck(owner.restorePreviousSession(),"restart after SIGKILL can restore the alternate checkpoint")
    await qaPause()
    let first=owner.documents[0],second=owner.documents[1]
    qaCheck(Data(first.raw!.utf8)==Data("\u{feff}# 更新的草稿\r\n保留空格  \n".utf8)
        && first.missingSessionURL?.lastPathComponent=="Before.md" && second.missingSessionURL?.lastPathComponent=="Gone.md",
        "newest complete copy wins and retains both missing original paths")
    _ = try await qaJS(owner,"document.querySelector('#missing-session-files').click()")
    let listed=try await qaJS(owner,"Array.from(document.querySelectorAll('[role=option]')).map(el=>el.textContent).join(' ')") as? String
    qaCheck(listed?.contains("Before.md")==true && listed?.contains("Gone.md")==true,"the session panel lists all missing paths")
    _ = try await qaJS(owner,"Array.from(document.querySelectorAll('[role=option]')).find(el=>el.textContent.includes('Gone.md')).click()")
    await qaPause()
    qaCheck(owner.document===second,"choosing a missing path switches to its retained draft")
    _ = try await qaJS(owner,"document.querySelector('#remove-missing-session-file').click()")
    await qaPause()
    qaCheck(owner.document===first && owner.documents.count==1,"removing the missing entry uses the unsaved confirmation and retains the other tab")
    let found=qaRoot.appendingPathComponent("After.md")
    let mismatch=qaRoot.appendingPathComponent("Wrong.md")
    try Data("无关内容".utf8).write(to:mismatch)
    qaCheck(!owner.reattachMovedDocument(mismatch) && owner.reattachMovedDocument(found),"relink checks the original baseline bytes")
    await qaPause()
    let hasEntry=try await qaJS(owner,"!document.querySelector('#missing-session-files').hidden") as? Bool
    let live=try await qaJS(owner,"window.mokune.snapshot().raw") as? String
    let disk=try Data(contentsOf:found)
    qaCheck(hasEntry==false && live==first.raw && first.url==found && disk==first.baseline,"relink clears the missing entry and keeps the original and current draft intact")
    exit(0)
 } else if qaPhase=="move" {
    let root=qaRoot.appendingPathComponent("workspace",isDirectory:true);try FileManager.default.createDirectory(at:root.appendingPathComponent("old"),withIntermediateDirectories:true);try FileManager.default.createDirectory(at:root.appendingPathComponent("deep/sub"),withIntermediateDirectories:true);try FileManager.default.createDirectory(at:root.appendingPathComponent("assets"),withIntermediateDirectories:true)
    let image="<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"80\" height=\"60\"><rect width=\"80\" height=\"60\" fill=\"red\"/></svg>";try Data(image.utf8).write(to:root.appendingPathComponent("assets/a.svg"))
    let a=DocumentSession(id:"a"),b=DocumentSession(id:"b")
    a.url=root.appendingPathComponent("index.md");a.raw="\u{FEFF}# 首页\r\n\r\n[目标](old/b.md)\r\n未保存 A";a.baseline=Data("[目标](old/b.md)\r\n".utf8);a.dirty=true;try a.baseline!.write(to:a.url!)
    b.url=root.appendingPathComponent("old/b.md");b.raw="# B\n\n![图](../assets/a.svg)\n\n[首页](../index.md)\n未保存 B";b.baseline=Data("# B\n".utf8);b.dirty=true;try b.baseline!.write(to:b.url!)
    let closed=root.appendingPathComponent("closed.md");try Data("[目标](old/b.md)  \r\n".utf8).write(to:closed)
    owner.workspace=WorkspaceDirectory(root:root);owner.documents=[a,b];owner.activateDocument(a);await qaPause()
    owner.mutateWorkspace(["id":"native-move","operation":"move","path":"old/b.md","parent":"deep/sub","workspaceToken":owner.workspaceToken])
    for _ in 0..<20{await qaPause();if owner.pendingWorkspaceMoveID==nil{break}}
    qaCheck(b.url?.path==root.appendingPathComponent("deep/sub/b.md").path,"real bridge moves source and updates background tab path")
    qaCheck(a.raw!.contains("deep/sub/b.md") && a.raw!.contains("未保存 A"),"active unsaved draft keeps edits while incoming link changes")
    qaCheck(b.raw!.contains("../../assets/a.svg") && b.raw!.contains("未保存 B"),"background unsaved draft rebases outgoing image without losing text")
    qaCheck((try FileStore.decode(Data(contentsOf:closed)))=="[目标](deep/sub/b.md)  \r\n","closed document link changes preserve CRLF and trailing spaces")
    let diskA=try Data(contentsOf:a.url!),diskB=try Data(contentsOf:b.url!)
    qaCheck(diskA==a.baseline && diskB==b.baseline,"open drafts stay unsaved on disk")
    _ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'undo'})");qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as! String).contains("old/b.md"),"native WebKit link update is undoable")
    owner.activateDocument(b);await qaPause();await qaPause()
    qaCheck((try await qaJS(owner,"document.querySelector('.md-image-preview img')?.naturalWidth || 0") as? Int)==80,"rebased image renders through native workspace-scoped image handler")
    let imageRoot=b.url!.deletingLastPathComponent(),reader=ExportAssetReader()
    let exported:[String]=try await withCheckedThrowingContinuation{continuation in reader.read([["reference":"../../assets/a.svg","url":"local","kind":"local"]],root:imageRoot,allowedRoot:owner.images.scope(for:imageRoot)){continuation.resume(with:$0)}}
    qaCheck(exported.first=="data:image/svg+xml;base64,"+Data(image.utf8).base64EncodedString(),"export reads the same rebased image bytes as native preview")
    print("Native link-maintenance integration passed");exit(0)
 } else if qaPhase=="quit" {
    let a=DocumentSession(id:"a"),b=DocumentSession(id:"b"),c=DocumentSession(id:"c")
    a.raw="";b.raw="未保存";b.dirty=true;c.raw="";owner.documents=[a,b,c];owner.activateDocument(a);await qaPause();owner.closeAllDocuments()
 } else {
    qaCheck(owner.restorePreviousSession(),"fresh native process restores session")
    qaCheck(owner.documents.map{$0.id}==["a","b","c"] && owner.document.id=="b","all tabs and selected tab survive restart")
    await qaPause()
    let expected=try FileStore.decode(Data(contentsOf:qaRoot.appendingPathComponent("expected.txt")))
    let snap=try await qaJS(owner,"window.mokune.snapshot()") as! [String:Any]
    qaCheck(Data((snap["raw"] as! String).utf8)==Data(expected.utf8),"WebKit restores exact unsaved source")
    let selections=(snap["selection"] as! [String:Any])["ranges"] as! [[String:Any]]
    qaCheck(selections[0]["head"] as? Int==152 && snap["sourceMode"] as? Bool==true,"restored caret and editing mode")
    let scroll=try await qaJS(owner,"document.querySelector('.cm-scroller').scrollTop") as! Double
    qaCheck(scroll>100,"restored WebKit reading position")
    _ = try await qaJS(owner,"document.execCommand('insertText',false,'续写')");_ = try await qaJS(owner,"window.mokune.receive({type:'action',action:'undo'})")
    let after=try await qaJS(owner,"window.mokune.snapshot().raw") as! String;qaCheck(Data(after.utf8)==Data(expected.utf8),"fresh-session insertion undo preserves recovered draft")
    owner.activateDocument(owner.documents[0]);await qaPause();let a=try await qaJS(owner,"window.mokune.snapshot().raw") as! String
    qaCheck(a=="\u{FEFF}# A\r\n原文  \n","lazy background tab restore preserves original bytes")
    owner.activateDocument(owner.documents[2]);await qaPause();qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)=="","empty unnamed tab restores")
    owner.activateDocument(owner.documents[1]);await qaPause();owner.persistRecoveries()
    let report=["native process restart, order and active tab","dirty source bytes and reading position","Chinese insertion undo after restore","background saved and empty unnamed tabs"]
    try JSONSerialization.data(withJSONObject:report,options:.prettyPrinted).write(to:URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("output/session-app-checks.json"));exit(0)
 }
 }catch{fputs("Session app QA: \(error)\n",stderr);exit(1)}
}}
func qaWillClose(_ owner:AppDelegate){if qaPhase=="quit"{do{let archive=try SessionArchive.decode(Data(contentsOf:owner.sessionURL));qaCheck(archive.tabs.map{$0.id}==["a","b","c"] && archive.active=="a","graceful quit retains tabs and original active tab after discard");qaCheck(!archive.tabs[1].dirty && archive.tabs[1].raw.isEmpty,"discarded untitled content is not recovered");exit(0)}catch{fatalError("quit archive: \(error)")}}}
let app=NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
DispatchQueue.main.asyncAfter(deadline:.now()+40){fputs("Session app QA timeout\n",stderr);exit(1)}
app.run()
