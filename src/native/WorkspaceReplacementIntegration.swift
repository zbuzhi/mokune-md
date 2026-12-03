import AppKit
extension AppDelegate {
    func replacementDocuments()->[String:WorkspaceReplacement.OpenFile]{
        var opened=[String:WorkspaceReplacement.OpenFile]()
        for entry in documents{if let url=entry.url{opened[url.path] = .init(id:entry.id,revision:entry.revision,raw:entry.raw ?? entry.baseline.map{String(decoding:$0,as:UTF8.self)} ?? "",baseline:entry.baseline,readOnly:entry.position?.reading ?? false)}}
        return opened
    }
    func replacementUpdates(_ files:[WorkspaceReplacement.File],undo:Bool)->[[String:Any]]{
        var updates=[[String:Any]]()
        for file in files {
            guard let entry=documents.first(where:{$0.url==file.url}) else{continue}
            let before=undo ? file.after:file.before,after=undo ? file.before:file.after
            entry.raw=after;entry.baseline=file.disk;entry.stamp=stamp(file.url);entry.dirty=Data(after.utf8) != file.disk;entry.revision+=1;entry.mergeAuthorization=nil;entry.diskMergeSnapshot=nil
            var item:[String:Any]=["tabID":entry.id,"before":before,"after":after,"savedRaw":String(decoding:file.disk,as:UTF8.self),"revision":entry.revision]
            if !undo{item["changes"]=file.changes.map{$0.payload}}
            else {
                let normalized=file.before.replacingOccurrences(of:"\r\n",with:"\n").replacingOccurrences(of:"\r",with:"\n").replacingOccurrences(of:"^\u{feff}",with:"",options:.regularExpression) as NSString
                var delta=0,inverse=[[String:Any]]()
                for change in file.changes{inverse.append(["from":change.from+delta,"to":change.from+delta+change.insert.utf16.count,"insert":normalized.substring(with:NSRange(location:change.from,length:change.to-change.from))]);delta+=change.insert.utf16.count-(change.to-change.from)}
                item["changes"]=inverse
            }
            updates.append(item)
        }
        window.isDocumentEdited=document.dirty;return updates
    }
    func workspaceReplacement(_ body:[String:Any]){
        guard let id=body["id"] as? String else{return}
        func reply(_ payload:[String:Any]){var payload=payload;payload["id"]=id;payload["type"]="workspaceReplaceResult";send(payload)}
        func failure(_ error:Error){
            let issues=(error as? WorkspaceReplacementError)?.issues ?? []
            reply(["error":error.localizedDescription,"canUndo":lastWorkspaceReplacement?.root==workspace?.root && lastWorkspaceReplacement != nil,
                   "issues":issues.prefix(40).map{$0.payload},"issueCount":issues.count,"workspaceToken":workspaceToken])
        }
        let operation=body["operation"] as? String ?? ""
        if operation=="discard"{replacementProgress?.cancel();replacementProgress=nil;pendingWorkspaceReplacement=nil;reply([:]);return}
        guard ready,!inputComposing,!modalBusy,pendingAction==nil,pendingWorkspaceMoveID==nil,!allowClose,let directory=workspace else{reply(["error":"请先打开文件夹并完成当前输入，再进行跨文件替换。"]);return}
        if operation=="preview"{
            replacementProgress?.cancel();let progress=Progress(totalUnitCount:1);replacementProgress=progress;pendingWorkspaceReplacement=nil
            let opened=replacementDocuments(),token=workspaceToken
            DispatchQueue.global(qos:.userInitiated).async{
                let result=Result{try WorkspaceReplacement.prepare(query:body["query"] as? String ?? "",replacement:body["replacement"] as? String ?? "",token:token,directory:directory,opened:opened,caseSensitive:body["caseSensitive"] as? Bool ?? false,wholeWord:body["wholeWord"] as? Bool ?? false,regularExpression:body["regularExpression"] as? Bool ?? false,pathFilter:body["pathFilter"] as? String ?? "",include:body["include"] as? String ?? "",exclude:body["exclude"] as? String ?? "",cancelled:{progress.isCancelled})}
                DispatchQueue.main.async{
                    guard !progress.isCancelled,self.workspaceToken==token,self.replacementProgress===progress else{reply(["error":"预览已取消或文件夹已切换。"]);return}
                    switch result{case .success(let plan):self.pendingWorkspaceReplacement=plan;reply(["planID":plan.id,"files":plan.files.map{$0.payload},"canUndo":self.lastWorkspaceReplacement?.root==directory.root]);case .failure(let error):failure(error)}
                }
            };return
        }
        do{
            if operation=="detail"{
                guard let plan=pendingWorkspaceReplacement,plan.token==workspaceToken,body["planID"] as? String==plan.id,let file=plan.files.first(where:{$0.path==body["path"] as? String}) else{throw WorkspaceReplacementError.stale}
                reply(["before":file.before,"after":file.after,"changes":file.changes.map{$0.payload}]);return
            }
            if operation=="apply"{
                guard let plan=pendingWorkspaceReplacement,plan.token==workspaceToken,body["planID"] as? String==plan.id,let paths=body["paths"] as? [String] else{throw WorkspaceReplacementError.stale}
                let selected=try plan.selected(paths);try plan.validate(selected,directory:directory,opened:replacementDocuments())
                // Preserve disk bytes and unsaved source before any write begins.
                for file in selected {
                    do {
                        try versionStore.record(file.disk,document:file.url)
                        if Data(file.before.utf8) != file.disk{try versionStore.record(Data(file.before.utf8),document:file.url)}
                    }catch{
                        throw WorkspaceReplacementError.writeFailed(error.localizedDescription,[file.issue("无法保留替换前版本")],rollbackIncomplete:false)
                    }
                }
                try WorkspaceReplacement.write(selected.filter{$0.tabID==nil}.map{.init(path:$0.path,url:$0.url,before:$0.disk,after:Data($0.after.utf8),line:$0.line,column:$0.column)},directory:directory)
                let updates=replacementUpdates(selected.filter{$0.tabID != nil},undo:false)
                lastWorkspaceReplacement=WorkspaceReplacementUndo(root:directory.root,files:selected);pendingWorkspaceReplacement=nil
                persistRecoveries();publishTabs();publishWorkspace(invalidate:true)
                reply(["updates":updates,"canUndo":true,"fileCount":selected.count,"count":selected.reduce(0){$0+$1.count}]);return
            }
            if operation=="undo"{
                guard let history=lastWorkspaceReplacement else{throw WorkspaceReplacementError.empty}
                let writes=try history.writes(directory:directory,opened:replacementDocuments())
                try WorkspaceReplacement.write(writes,directory:directory)
                let updates=replacementUpdates(history.files,undo:true)
                lastWorkspaceReplacement=nil;pendingWorkspaceReplacement=nil;persistRecoveries();publishTabs();publishWorkspace(invalidate:true)
                reply(["updates":updates,"canUndo":false,"fileCount":history.files.count]);return
            }
            reply(["error":"未知的跨文件替换操作。"])
        }catch{
            if operation=="apply"{pendingWorkspaceReplacement=nil}
            failure(error)
        }
    }
}
