let qaCloseResponse:NSApplication.ModalResponse = .alertSecondButtonReturn
let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1],isDirectory:true)
var qaFailedFile:String?
var qaWrites=[String]()
func qaReplacementWrite(_ data:Data,_ url:URL,_ baseline:Data?)throws {
    qaWrites.append(url.lastPathComponent)
    if url.lastPathComponent==qaFailedFile {throw CocoaError(.fileWriteOutOfSpace)}
    try FileStore.atomicWrite(data,to:url,baseline:baseline)
}
func qaCheck(_ value:Bool,_ message:String){
    guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)}
    print("PASS: \(message)")
}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any? {
    try await withCheckedThrowingContinuation{continuation in
        owner.webView.evaluateJavaScript(script){value,error in
            if let error{continuation.resume(throwing:error)}
            else{continuation.resume(returning:value)}
        }
    }
}
@MainActor func qaWait(_ owner:AppDelegate,_ script:String)async throws {
    for _ in 0..<120 {
        if try await qaJS(owner,script) as? Bool==true{return}
        try await Task.sleep(nanoseconds:100_000_000)
    }
    throw NSError(domain:"Replacement QA wait: "+script,code:1)
}

func searchHarnessReady(_ owner:AppDelegate){Task{@MainActor in
    do {
        let root=qaRoot.appendingPathComponent("workspace",isDirectory:true)
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
        let open=DocumentSession(id:"draft")
        let a=root.appendingPathComponent("a.md"),b=root.appendingPathComponent("b.md"),c=root.appendingPathComponent("c.md")
        let disk=Data("# 已保存\r\n".utf8),draft="\u{feff}# 未保存\r\nneedle x  \n"
        let closed=Data("# 原文\r\nneedle x  \n".utf8)
        open.url=a;open.baseline=disk;open.raw=draft;open.dirty=true
        try disk.write(to:a);try closed.write(to:b);try closed.write(to:c)
        owner.documents=[open];owner.workspace=WorkspaceDirectory(root:root);owner.activateDocument(open)
        try await qaWait(owner,"document.querySelector('#filename').textContent==='a.md'")
        _ = try await qaJS(owner, """
             window.mokune.receive({type:'action',action:'workspaceReplace'});
             const input=document.querySelector('#workspace-search-input');
             input.value='needle';input.dispatchEvent(new Event('input',{bubbles:true}));
             const replacement=document.querySelector('[aria-label="替换内容"]');
             replacement.value='changed';replacement.dispatchEvent(new Event('input',{bubbles:true}));
             Array.from(document.querySelectorAll('button')).find(button=>button.textContent.trim()==='预览替换…').click();
             """)
        try await qaWait(owner,"document.querySelectorAll('.replacement-file').length===3")
        qaFailedFile="c.md"
        _ = try await qaJS(owner,"document.querySelector('#workspace-replacement [data-apply]').click()")
        try await qaWait(owner,"document.querySelector('.replacement-status').textContent.includes('已回退')")
        let diskB=try Data(contentsOf:b),diskC=try Data(contentsOf:c)
        qaCheck(qaWrites==["b.md","c.md","b.md"] && diskB==closed && diskC==closed,
                "the real bridge rolls back the first closed file when the second write fails")
        let raw=try await qaJS(owner,"window.mokune.snapshot().raw") as? String
        qaCheck(raw==draft && open.raw==draft && owner.lastWorkspaceReplacement==nil &&
                owner.pendingWorkspaceReplacement==nil,"a failed batch publishes no changes to an open draft and no undo for the failed operation")
        qaCheck((try await qaJS(owner,"document.querySelector('.replacement-issues button').textContent==='c.md'&&document.querySelector('#workspace-replacement [data-apply]').disabled") as? Bool)==true,
                "the failure identifies the document and requires fresh preview")
        let version=owner.versionStore.list(b).first
        guard let version else{throw NSError(domain:"Missing replacement recovery version",code:1)}
        qaCheck((try owner.versionStore.read(version.id,document:b))==closed,"original bytes remain available in version history")
        _ = try await qaJS(owner,"document.querySelector('.replacement-issues button').click()")
        try await qaWait(owner,"document.querySelector('#filename').textContent==='c.md'&&!document.querySelector('#workspace-replacement').open")
        qaCheck((try await qaJS(owner,"window.mokune.snapshot().selection.ranges[0].head") as? Int)==5,
                "opening the reported document lands at its planned line and column")
        UserDefaults(suiteName:"local.mokune.search-qa")?.removePersistentDomain(forName:"local.mokune.search-qa")
        exit(0)
    }catch{fputs("Replacement app QA: \(error)\n",stderr);exit(1)}
}}
let app=NSApplication.shared;app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
DispatchQueue.main.asyncAfter(deadline:.now()+55){fputs("Replacement app QA timeout\n",stderr);exit(1)}
app.run()
