import AppKit
extension AppDelegate {
    func readPlainClipboard(_ body:[String:Any],from pasteboard:NSPasteboard = .general) {
        guard let id=body["id"] as? String else{return}
        guard !inputComposing,let text=pasteboard.string(forType:.string),!text.isEmpty else{
            send(["type":"clipboardResult","id":id,"error":"剪贴板中没有可粘贴的纯文本，或候选输入尚未完成。"]);return
        }
        guard text.utf8.count<=20*1024*1024 else{
            send(["type":"clipboardResult","id":id,"error":"纯文本超过 20 MB，无法使用匹配样式粘贴。"]);return
        }
        send(["type":"clipboardResult","id":id,"text":text])
    }
    @objc func pasteMatchingStyle(){
        if ready && !inputComposing && !modalBusy {send(["type":"shortcutCommand","commandID":"pasteMatchingStyle"])}
    }
    func extendEditorContextMenu(_ menu:NSMenu) {
        guard ready,!composing,!modalBusy,hasMarkdownSelection,
              !menu.items.contains(where:{$0.action==#selector(copySelectionMarkdown)}) else{return}
        if !menu.items.isEmpty && menu.items.last?.isSeparatorItem==false {menu.addItem(.separator())}
        item(menu,"复制选区的 Markdown",#selector(copySelectionMarkdown),"")
    }
    @objc func copySelectionMarkdown(){
        if ready && !composing && !modalBusy {send(["type":"shortcutCommand","commandID":"copySelectionMarkdown"])}
    }
    @objc func renumberOrderedList(){
        if ready && !composing && !modalBusy {send(["type":"shortcutCommand","commandID":"renumberOrderedList"])}
    }
    @objc func copyCurrentLine(){
        if ready && !composing && !modalBusy {send(["type":"shortcutCommand","commandID":"copyCurrentLine"])}
    }
    @objc func duplicateLinesUp(){
        if ready && !composing && !modalBusy {send(["type":"shortcutCommand","commandID":"duplicateLinesUp"])}
    }
    @objc func duplicateLinesDown(){
        if ready && !composing && !modalBusy {send(["type":"shortcutCommand","commandID":"duplicateLinesDown"])}
    }
    @objc func moveSelectedLinesUp(){
        if ready && !composing && !modalBusy {send(["type":"shortcutCommand","commandID":"moveSelectedLinesUp"])}
    }
    @objc func moveSelectedLinesDown(){
        if ready && !composing && !modalBusy {send(["type":"shortcutCommand","commandID":"moveSelectedLinesDown"])}
    }
    func copyTableText(_ body:[String:Any],to pasteboard:NSPasteboard = .general) {
        copyPlainText(body,to:pasteboard,limit:1024*1024,invalid:"候选输入未完成或表格超过复制上限。")
    }
    func copyDocumentText(_ body:[String:Any],to pasteboard:NSPasteboard = .general) {
        copyPlainText(body,to:pasteboard,limit:40*1024*1024,invalid:"候选输入未完成或文稿超过复制上限。")
    }
    func copyWorkspacePath(_ body:[String:Any],to pasteboard:NSPasteboard = .general) {
        guard let id=body["id"] as? String else{return}
        func fail(_ message:String){send(["type":"clipboardResult","id":id,"error":message])}
        guard ready,!composing else{fail("请先完成当前输入。");return}
        guard let directory=workspace,body["workspaceToken"] as? String==workspaceToken,let path=body["path"] as? String else{fail("文件夹已切换，请重试。");return}
        do{
            let url=try directory.resolve(path)
            let text:String
            if body["absolute"] as? Bool==true{text=url.path}
            else if url.path==directory.root.path{text="."}
            else if let relative=directory.relative(url){text=relative}
            else{throw WorkspaceError.outsideRoot}
            copyPlainText(["id":id,"text":text],to:pasteboard,limit:40*1024*1024,invalid:"路径无法复制。")
        }catch{fail("无法复制路径，项目可能已移动或不可访问。")}
    }
    private func copyPlainText(_ body:[String:Any],to pasteboard:NSPasteboard,limit:Int,invalid:String) {
        guard let id=body["id"] as? String else{return}
        guard !composing,let text=body["text"] as? String,text.utf8.count<=limit else{send(["type":"clipboardResult","id":id,"error":invalid]);return}
        pasteboard.clearContents()
        let success=pasteboard.setString(text,forType:.string)
        send(success ? ["type":"clipboardResult","id":id] : ["type":"clipboardResult","id":id,"error":"未能写入系统剪贴板，请重试。"])
    }
    @objc func showPreferences(){if ready && !composing{action("preferences")}}
    @objc func toggleReading(){if ready && !composing{action("reading")}}
    @objc func documentStatistics(){if ready && !composing{action("statistics")}}
    @objc func toggleTask(){if ready && !composing{action("toggleTask")}}
    @objc func goTo(){if ready && !composing{action("goTo")}}
    @objc func showHelp(){if ready && !composing{action("help")}}
    @objc func showCommands(){if ready && !composing{action("commands")}}
    @objc func quickOpen(){if ready && !composing{action("quickOpen")}}
    func queryWorkspaceFiles(_ body:[String:Any]) {
        guard let id=body["id"] as? String else{return}
        guard let directory=workspace else{send(["type":"workspaceFiles","id":id,"error":"先打开文件夹（⌘⇧O），再快速查找文稿。"]);return}
        let token=workspaceToken,generation=workspaceIndexGeneration
        if let cached=workspaceIndexCache,cached.token==token{send(["type":"workspaceFiles","id":id,"token":token,"rootPath":directory.root.path,"items":cached.items,"truncated":cached.truncated]);return}
        DispatchQueue.global(qos:.userInitiated).async{
            let result=WorkspaceIndex.files(in:directory)
            DispatchQueue.main.async {
                guard self.workspaceToken==token else {
                    self.send(["type":"workspaceFiles","id":id,"error":"文件夹已切换，请重新查找。"])
                    return
                }
                guard self.workspaceIndexGeneration==generation else {
                    self.queryWorkspaceFiles(body)
                    return
                }
                self.workspaceIndexCache=(token,result.items,result.truncated)
                self.send(["type":"workspaceFiles","id":id,"token":token,"rootPath":directory.root.path,"items":result.items,"truncated":result.truncated])
            }
        }
    }
    @objc func workspaceSearch(){if ready && !composing{action("workspaceSearch")}}
    @objc func showWorkspaceReplace(){if ready && !composing{action("workspaceReplace")}}
    func cancelWorkspaceSearch(_ body:[String:Any]){
        guard let task=workspaceSearchTask,body["clientID"] as? String==task.clientID else{return}
        task.progress.cancel()
    }
    func invalidateWorkspaceSearch(){workspaceSearchRevision+=1;workspaceSearchTask?.progress.cancel()}
    func refreshWorkspaceSearch(_ absolutePaths:[String]?){
        guard let directory=workspace else{return}
        workspaceSearchRevision+=1;workspaceSearchTask?.progress.cancel()
        let revision=workspaceSearchRevision,prefix=directory.root.path=="/" ? "/":directory.root.path+"/"
        let paths=absolutePaths.flatMap{items->[String]? in
            if items.contains(directory.root.path){return nil}
            return items.filter{$0.hasPrefix(prefix)}.map{String($0.dropFirst(prefix.count))}
        }
        workspaceSearchQueue.addOperation{
            guard self.searchLibrary?.directory.root==directory.root else{return}
            // An earlier explicit invalidation still requires a full rebuild.
            if self.searchLibraryRevision==revision-1{self.searchLibrary?.refresh(paths:paths)}else{self.searchLibrary?.invalidate()}
            self.searchLibraryRevision=revision;self.searchPage=nil
        }
    }
    func searchWorkspace(_ body:[String:Any]){
        guard let id=body["id"] as? String,let query=body["query"] as? String else{return}
        guard let directory=workspace else{send(["type":"workspaceSearchResults","id":id,"error":"请先打开文件夹（⌘⇧O）。"]);return}
        let pattern:WorkspaceSearchPattern,rules:WorkspaceSearchRules
        let path=String((body["pathFilter"] as? String ?? "").prefix(500)),include=body["include"] as? String ?? "",exclude=body["exclude"] as? String ?? ""
        do{pattern=try WorkspaceSearchPattern(query,caseSensitive:body["caseSensitive"] as? Bool ?? false,wholeWord:body["wholeWord"] as? Bool ?? false,regularExpression:body["regularExpression"] as? Bool ?? false);rules=try WorkspaceSearchRules(pathFilter:path,include:include,exclude:exclude)}
        catch{
            var response=["type":"workspaceSearchResults","id":id,"error":error.localizedDescription]
            if case WorkspaceSearchError.pattern = error {response["errorKind"]="pattern"}
            send(response);return
        }
        if let old=workspaceSearchTask{old.progress.cancel();send(["type":"workspaceSearchResults","id":old.id,"cancelled":true,"items":[]])}
        if body["forceRefresh"] as? Bool==true{workspaceSearchRevision+=1}
        let token=workspaceToken,revision=workspaceSearchRevision,clientID=body["clientID"] as? String ?? id,progress=Progress(totalUnitCount:1)
        workspaceSearchTask=(id,clientID,progress)
        var overrides=[String:String]()
        for document in documents{if document.dirty,let url=document.url,let path=directory.relative(url),let raw=document.raw{overrides[path]=raw}}
        let next=body["sessionID"] as? String
        let signature="\(query)\u{0}\(pattern.expression.pattern)\u{0}\(pattern.expression.options.rawValue)\u{0}\(path)\u{0}\(include)\u{0}\(exclude)"
        workspaceSearchQueue.addOperation{
            if progress.isCancelled{DispatchQueue.main.async{self.finishWorkspaceSearch(id:id,token:token,response:["items":[],"stopped":true,"hasMore":true])};return}
            if self.searchLibrary?.directory.root != directory.root{self.searchLibrary=WorkspaceSearchLibrary(directory:directory);self.searchLibraryRevision = -1;self.searchPage=nil}
            guard let library=self.searchLibrary else{return}
            if self.searchLibraryRevision != revision{library.invalidate();self.searchLibraryRevision=revision;self.searchPage=nil}
            if let next=next,(self.searchPage?.session.id != next||self.searchPage?.signature != signature||self.searchPage?.overrides != overrides){DispatchQueue.main.async{self.finishWorkspaceSearch(id:id,token:token,response:["error":"搜索内容或文件已变化，请刷新结果。","stale":true])};return}
            if next==nil{self.searchPage=(WorkspaceSearchPageSession(pattern:pattern,rules:rules,overrides:overrides),signature,overrides)}
            guard let session=self.searchPage?.session else{return}
            var last=Date.distantPast
            let result=session.page(library:library,cancelled:{progress.isCancelled},progress:{phase,scanned,total in
                guard Date().timeIntervalSince(last)>=0.12 else{return};last=Date()
                DispatchQueue.main.async{guard self.workspaceSearchTask?.id==id,self.workspaceToken==token else{return};self.send(["type":"workspaceSearchProgress","id":id,"clientID":clientID,"token":token,"phase":phase,"scanned":scanned,"total":total])}
            })
            DispatchQueue.main.async{self.finishWorkspaceSearch(id:id,token:token,response:result)}
        }
    }
    func finishWorkspaceSearch(id:String,token:String,response:[String:Any]){
        guard workspaceSearchTask?.id==id else{return};workspaceSearchTask=nil
        var response=response;response["type"]="workspaceSearchResults";response["id"]=id;response["token"]=token
        if workspaceToken != token{response["error"]="文件夹已切换，请重新查找。"};send(response)
    }
}
