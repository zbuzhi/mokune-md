import AppKit
extension AppDelegate {
    var sessionURL:URL{recoveryURL.deletingLastPathComponent().appendingPathComponent("session.json")}
    func scheduleSession(){
        guard ready,!restoringSession else{return}
        sessionWrite?.cancel()
        let job=DispatchWorkItem{[weak self] in self?.persistSession(inBackground:true)}
        sessionWrite=job
        DispatchQueue.main.asyncAfter(deadline:.now()+0.4,execute:job)
    }
    private func sessionCheckpoint()->() throws -> Data {
        checkpoint=max(checkpoint+1,Int64(Date().timeIntervalSince1970*1000))
        let tabs=SessionArchive.snapshot(documents),active=sessionActiveOverride ?? document.id
        let sequence=checkpoint,deferred=preserveUnreadRecovery
        return {try SessionArchive(snapshot:tabs,active:active,checkpoint:sequence,deferredRecovery:deferred).encode()}
    }
    private func writeSession(_ data:Data,to url:URL)throws {
        try FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)
        try data.write(to:url,options:.atomic)
    }
    func flushSessionBeforeTermination()->Bool {
        sessionWrite?.cancel()
        guard ready,!restoringSession,!composing else{action("closeCancelled");return false}
        let encode=sessionCheckpoint(),destination=sessionURL
        do{
            // Drain pending checkpoints before writing the final one.
            try sessionIO.sync { try writeSession(encode(),to:destination) }
            return true
        }catch{
            action("closeCancelled");self.error("会话保存失败，已取消退出或更新，请检查磁盘空间后重试：\(error.localizedDescription)")
            return false
        }
    }
    func persistSession(inBackground:Bool=false){persistCheckpoint(withRecovery:false,inBackground:inBackground)}
    func persistRecoveries(inBackground:Bool=false){persistCheckpoint(withRecovery:true,inBackground:inBackground)}
    private func persistCheckpoint(withRecovery:Bool,inBackground:Bool){
        sessionWrite?.cancel()
        guard ready,!restoringSession else{return}
        let encode=sessionCheckpoint(),primary=sessionURL
        let backup=withRecovery && !preserveUnreadRecovery ? recoveryURL:nil
        let write={ [self] in
            do{
                let data=try encode()
                // A complete backup can recover the session if the primary write fails.
                do{ try writeSession(data,to:primary) }
                catch{ NSLog("Mokune session: %@",error.localizedDescription) }
                if let backup{try writeSession(data,to:backup)}
            }catch{ NSLog("Mokune session checkpoint: %@",error.localizedDescription) }
        }
        if inBackground{sessionIO.async(execute:DispatchWorkItem(block:write))}
        else{sessionIO.sync(execute:write)}
    }
    func restorePreviousSession()->Bool {
        let primary=(try? Data(contentsOf:sessionURL)).flatMap{try? SessionArchive.decode($0)}
        let recovery=readRecovery()
        checkpoint=max(primary?.checkpoint ?? 0,recovery.session?.checkpoint ?? 0)
        let archive=SessionArchive.newest(primary,recovery.session)
        let deferred=archive?.deferredRecovery==true
        // Legacy recovery payloads have no checkpoint. A deferred session has not
        // incorporated the other archive, so reconcile those drafts separately.
        let supplemental=archive?.checkpoint == nil || deferred ? recovery.drafts : []
        if UserDefaults.standard.object(forKey:"Mokune.ResumeLastDocument") as? Bool == false {
            guard let archive else{return recoverIfNeeded(supplemental)}
            if supplemental.isEmpty {return recoverIfNeeded(RecoveryArchive.drafts(archive))}
            let entries=restoredEntries(archive,supplemental:supplemental)
            return recoverIfNeeded(RecoveryArchive.drafts(SessionArchive(entries,active:archive.active)))
        }
        guard let archive else{return recoverIfNeeded(supplemental)}
        return restoreSession(archive,supplemental:supplemental)
    }
    func restoreSession(_ archive:SessionArchive,supplemental:[[String:Any]]=[])->Bool {
        guard !archive.tabs.isEmpty || !supplemental.isEmpty else{return false}
        restoringSession=true;defer{restoringSession=false}
        let entries=restoredEntries(archive,supplemental:supplemental)
        guard let first=entries.first else{return false}
        documents=entries
        activateDocument(entries.first{$0.id==archive.active} ?? first)
        return true
    }
    private func restoredEntries(_ archive:SessionArchive,supplemental:[[String:Any]])->[DocumentSession] {
        var entries=archive.restore()
        for draft in supplemental {
            guard let raw=draft["raw"] as? String else{continue}
            let id=draft["id"] as? String,path=draft["path"] as? String
            let existing=entries.first{(id != nil && $0.id==id)||(path != nil && ($0.url ?? $0.missingSessionURL)?.path==path)}
            let date=(draft["modified"] as? Double).flatMap{$0.isFinite ? Date(timeIntervalSince1970:$0) : nil}
            if archive.deferredRecovery==true,let existing,let modified=existing.recoveryModified,
               date.map({$0<=modified}) ?? true{continue}
            guard existing != nil || entries.count<30 else{continue}
            let entry=existing ?? makeRecoveredDocument(draft,raw:raw)
            entry.raw=raw;entry.dirty=true
            entry.recoveryModified=date ?? entry.recoveryModified
            if let base=draft["baseline"] as? String{entry.baseline=Data(base64Encoded:base)}
            if existing==nil{entries.append(entry)}
        }
        return entries
    }
    func makeRecoveredDocument(_ draft:[String:Any],raw:String)->DocumentSession {
        let entry=DocumentSession(id:draft["id"] as? String ?? UUID().uuidString)
        entry.name=draft["name"] as? String ?? "恢复文稿.md"
        entry.raw=raw
        entry.dirty=true
        if let path=draft["path"] as? String,path.hasPrefix("/") {
            let url=URL(fileURLWithPath:path)
            if let base=draft["baseline"] as? String { entry.baseline=Data(base64Encoded:base) }
            if let baseline=entry.baseline,(try? Data(contentsOf:url))==baseline {
                entry.url=url;entry.stamp=stamp(url)
            }else if isMissingDocument(url) {
                entry.missingSessionURL=url
            }
        }
        return entry
    }
}
