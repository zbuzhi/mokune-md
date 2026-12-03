import AppKit
extension AppDelegate {
    func publishTabs(){
        scheduleSession()
        let closed=closedDocuments.items.reversed().map{["id":$0.id,"name":$0.name,"path":$0.url?.path ?? ""]}
        let items=documents.map{["id":$0.id,"name":$0.placeholder ? "写作札记.md":$0.displayName,"path":$0.url?.path ?? "","missingSessionPath":$0.missingSessionURL?.path ?? "","dirty":$0.dirty,"pinned":$0.pinned,"preview":$0.isPreview] as [String:Any]}
        send(["type":"tabs","active":document.id,"canReopen":!closed.isEmpty,"closed":closed,"items":items])
    }
    func activateDocument(_ target:DocumentSession,reopened:Bool=false){
        guard !composing else{return}
        document=target
        target.fileWriteRestricted=target.url.map(FileStore.isWriteRestricted) ?? false
        images.root=target.url?.deletingLastPathComponent();images.token=target.imageToken;images.remember()
        window.title="\(target.displayName) — Mokune MD";window.isDocumentEdited=target.dirty
        send(["type":"load","tabID":target.id,"raw":target.raw ?? target.baseline.map{String(decoding:$0,as:UTF8.self)} ?? "","name":target.displayName,"hasPath":target.url != nil,"documentKey":target.url?.path ?? "","imageBase":images.base,"folder":target.url?.deletingLastPathComponent().lastPathComponent ?? "本地文稿","recovered":target.dirty,"savedRaw":target.url.flatMap{_ in target.baseline}.map{String(decoding:$0,as:UTF8.self)} ?? "\0","position":target.position.map{$0.payload as Any} ?? NSNull(),"fileWriteRestricted":target.fileWriteRestricted,"restoreNotice":target.restoreNotice ?? "","missingSessionPath":target.missingSessionURL?.path ?? ""])
        if reopened,let position=target.position{send(["type":"restoreClosedPosition","tabID":target.id,"position":position.payload])}
        publishTabs();publishWorkspace();checkExternalChange()
    }
    func switchTab(_ body:[String:Any]){sessionActiveOverride=nil;guard !composing,!modalBusy,pendingAction==nil,let id=body["id"] as? String,let target=documents.first(where:{$0.id==id}),target !== document else{return};activateDocument(target)}
    func closeTab(_ body:[String:Any],fromBatch:Bool=false,completion:(()->Void)?=nil){
        guard ready,!composing,!modalBusy,pendingAction==nil,(pendingTabCloses.isEmpty||fromBatch),let id=body["id"] as? String,let target=documents.first(where:{$0.id==id}) else{return}
        if exportJob?.tabID==id && !confirmExportClose(){action("closeCancelled");return}
        let remove={
            guard let index=self.documents.firstIndex(where:{$0===target}) else{return}
            self.closedDocuments.record(target,index:index);let wasActive=target === self.document
            self.documents.remove(at:index);self.images.roots.removeValue(forKey:target.imageToken)
            self.send(["type":"tabClosed","id":id]);self.persistRecoveries()
            if self.documents.isEmpty{let empty=DocumentSession();self.documents=[empty];self.activateDocument(empty)}
            else if wasActive{self.activateDocument(self.documents[min(index,self.documents.count-1)])}
            else{self.publishTabs()}
            completion?()
        }
        if !target.dirty{remove();return}
        if target !== document{activateDocument(target)}
        guarded(remove)
    }
    func reorderTabs(_ body:[String:Any]){
        guard ready,!composing,!modalBusy,pendingAction==nil,pendingTabCloses.isEmpty,let ids=body["ids"] as? [String],let reordered=TabOperations.reordered(documents,ids:ids) else{publishTabs();return}
        documents=reordered;publishTabs()
    }
    func setTabPinned(_ body:[String:Any]){
        guard ready,!composing,!modalBusy,pendingAction==nil,pendingTabCloses.isEmpty,let id=body["id"] as? String,let pinned=body["pinned"] as? Bool,let target=documents.first(where:{$0.id==id}) else{return}
        target.pinned=pinned;if pinned{target.isPreview=false};documents=TabOperations.pinnedFirst(documents);publishTabs()
    }
    func keepPreviewTab(_ body:[String:Any]){
        guard ready,!composing,!modalBusy,pendingAction==nil,pendingTabCloses.isEmpty,
              let id=body["id"] as? String,let target=documents.first(where:{$0.id==id && $0.isPreview}) else{return}
        target.isPreview=false;if let url=target.url{noteRecent(url)};publishTabs()
    }
    func closeTabs(_ body:[String:Any]){
        guard ready,!composing,!modalBusy,pendingAction==nil,pendingTabCloses.isEmpty,let operation=body["operation"] as? String else{return}
        let target=body["id"] as? String
        // Group operations keep their context target active. Build their queue
        // against that target so previous selection does not reorder prompts.
        let queue=TabOperations.closing(documents,operation:operation,target:target,active:operation=="all" ? document.id:(target ?? document.id))
        guard !queue.isEmpty else{return}
        if let id=exportJob?.tabID,queue.contains(id),!confirmExportClose(){return}
        let unsaved=queue.compactMap { id in documents.first(where:{$0.id==id && $0.dirty}) }
        guard confirmBatchClose(unsaved) else{drainDeferredOpens();return}
        pendingTabCloses=queue
        batchReturnTabID=operation=="all" ? nil:target
        send(["type":"tabCloseBatch","active":true])
        if let id=batchReturnTabID,let keep=documents.first(where:{$0.id==id}),keep !== document{activateDocument(keep)}
        closeNextTabInBatch()
    }
    private func confirmBatchClose(_ unsaved:[DocumentSession])->Bool {
        guard !unsaved.isEmpty else{return true}
        let alert=NSAlert()
        alert.messageText="有 \(unsaved.count) 份文稿尚未保存"
        alert.informativeText="继续后会逐份确认是否保存。"
        alert.addButton(withTitle:"继续")
        alert.addButton(withTitle:"取消").keyEquivalent="\u{1b}"
        let duplicates=Dictionary(grouping:unsaved,by:{ $0.displayName })
        let titles=unsaved.map { entry in
            if duplicates[entry.displayName,default:[]].count>1 { return entry.url?.path ?? entry.displayName }
            return entry.displayName
        }
        let frame=NSRect(x:0,y:0,width:390,height:min(200,26+24*titles.count))
        let scroll=NSScrollView(frame:frame)
        scroll.hasVerticalScroller=true
        let list=NSTextView(frame:frame)
        list.isEditable=false
        list.isVerticallyResizable=true
        list.textContainer?.widthTracksTextView=true
        list.textContainerInset=NSSize(width:6,height:6)
        list.string=titles.joined(separator:"\n")
        scroll.documentView=list
        alert.accessoryView=scroll
        modalBusy=true
        let response=alert.runModal()
        modalBusy=false
        guard response == .alertFirstButtonReturn else{return false}
        batchSaves=(total:unsaved.count,saved:0)
        persistRecoveries()
        return true
    }
    func closeNextTabInBatch(){
        guard let id=pendingTabCloses.first else{finishTabCloseBatch();return}
        guard ready,!composing,!modalBusy,pendingAction==nil else{finishTabCloseBatch(cancelled:true);return}
        guard documents.contains(where:{$0.id==id}) else{pendingTabCloses.removeFirst();closeNextTabInBatch();return}
        closeTab(["id":id],fromBatch:true){[weak self] in
            guard let self=self,self.pendingTabCloses.first==id else{return}
            self.pendingTabCloses.removeFirst();self.closeNextTabInBatch()
        }
    }
    func finishTabCloseBatch(cancelled:Bool=false){
        let target=batchReturnTabID;pendingTabCloses=[];batchReturnTabID=nil;batchSaves=nil
        send(["type":"tabCloseBatch","active":false])
        if !cancelled,let id=target,let keep=documents.first(where:{$0.id==id}),keep !== document{activateDocument(keep)}
    }
    @objc func previousTab(){action("previousTab")}
    @objc func nextTab(){action("nextTab")}
    @objc func reopenClosedTab(){if ready && !composing && !modalBusy && pendingAction==nil{action("reopenClosedTab")}}
    func restoreClosedTab(_ body:[String:Any]=[:]){
        guard ready,!composing,!modalBusy,pendingAction==nil,!allowClose,pendingTabCloses.isEmpty else{return}
        let closed:ClosedTab?
        if let id=body["id"] as? String{closed=closedDocuments.items.first{$0.id==id}}
        else{closed=closedDocuments.items.last}
        guard let closed else{return}
        if let url=closed.url,let existing=documents.first(where:{$0.url==url}){
            closedDocuments.remove(closed.id);existing.isPreview=false;activateDocument(existing);return
        }
        guard documents.count<30 else{error("最多同时打开 30 份文稿，请先关闭部分标签。");return}
        do {
            let restored=try closed.restore();restored.stamp=restored.url.flatMap{stamp($0)}
            closedDocuments.remove(closed.id);documents.insert(restored,at:min(closed.index,documents.count));documents=TabOperations.pinnedFirst(documents);activateDocument(restored,reopened:true)
            if let url=restored.url{noteRecent(url)}
        }catch{self.error("无法恢复关闭的标签：原文件可能已移动或无法读取。关闭记录仍保留。")}
    }
    func closeAllDocuments(){
        guard !composing,!modalBusy,pendingAction==nil else{action("closeCancelled");return}
        guard confirmExportClose() else{action("closeCancelled");return}
        if sessionActiveOverride==nil {
            let unsaved=documents.filter { $0.dirty }
            if unsaved.count>1 && !confirmBatchClose(unsaved) { action("closeCancelled");drainDeferredOpens();return }
            sessionActiveOverride=document.id
        }
        if let pending=documents.first(where:{$0.dirty}) {
            if pending !== document{activateDocument(pending)}
            let draftBefore=pending.raw
            guarded{
                // Saving/discarding must not remove tabs from the next session.
                if pending.raw==nil,draftBefore != pending.baseline.map({String(decoding:$0,as:UTF8.self)}){self.send(["type":"load","tabID":pending.id,"replace":true,"raw":pending.baseline.map{String(decoding:$0,as:UTF8.self)} ?? "","name":pending.displayName,"hasPath":pending.url != nil,"documentKey":pending.url?.path ?? "","imageBase":self.images.base])}
                self.persistRecoveries();self.closeAllDocuments()
            }
        }else{
            guard flushSessionBeforeTermination() else {return}
            allowClose=true
            if terminationPending{terminationPending=false;NSApp.reply(toApplicationShouldTerminate:true)}else{window.close()}
        }
    }
}
