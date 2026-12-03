import AppKit
import UniformTypeIdentifiers
extension AppDelegate {
    var versionStore:VersionStore{VersionStore(root:recoveryURL.deletingLastPathComponent().appendingPathComponent("versions"))}
    @objc func showVersions(){if ready && !composing{action("versions")}}
    func compareDisk(_ body:[String:Any]) {
        guard let id=body["id"] as? String else{return}
        guard ready,!inputComposing,!modalBusy,let url=fileURL else{send(["type":"documentData","id":id,"error":"请先保存文稿，再比较磁盘版本。"]);return}
        do {
            let bytes=try Data(contentsOf:url),raw=try FileStore.decode(bytes)
            if let current=body["raw"] as? String,let revision=body["revision"] as? Int,revision==document.revision {
                let snapshot=DiskMergeSnapshot(url:url,current:Data(current.utf8),baseline:document.baseline,revision:revision,disk:bytes);document.diskMergeSnapshot=snapshot
                send(["type":"documentData","id":id,"raw":raw,"token":images.token,"snapshot":snapshot.id])
            }else{send(["type":"documentData","id":id,"raw":raw,"token":images.token])}
        }catch{send(["type":"documentData","id":id,"error":"磁盘文稿无法读取，当前编辑仍保留：\(error.localizedDescription)"])}
    }
    func validateMerge(_ body:[String:Any]) {
        guard let id=body["id"] as? String else{return}
        do {
            guard ready,!inputComposing,!modalBusy,pendingAction==nil,let snapshot=document.diskMergeSnapshot,let token=body["snapshot"] as? String,let url=fileURL,let raw=body["raw"] as? String,let revision=body["revision"] as? Int,document.revision==revision,document.raw==raw else{throw FileStoreError.conflict}
            try snapshot.validate(id:token,url:url,current:Data(raw.utf8),baseline:document.baseline,revision:revision)
            // Preserve both inputs before allowing the editor to apply a merge. Never write the document here.
            try versionStore.record(snapshot.current,document:url);try versionStore.record(snapshot.disk,document:url)
            try snapshot.validate(id:token,url:url,current:Data(raw.utf8),baseline:document.baseline,revision:document.revision)
            let authorization=UUID().uuidString;document.mergeAuthorization=(authorization,snapshot.disk)
            send(["type":"documentData","id":id,"mergeToken":authorization])
        }catch{send(["type":"documentData","id":id,"error":"磁盘或当前文稿已变化，未应用合并。请重新比较；当前编辑保持原样。"])}
    }
    func copyBeforeVersionRestore(_ body:[String:Any]) {
        guard let id=body["id"] as? String else{return}
        func reply(_ detail:[String:Any]){
            send(detail.merging(["type":"documentData","id":id]){first,_ in first})
        }
        let owner=document
        guard ready,editorPanelOpen,!inputComposing,!modalBusy,pendingAction==nil,
              let original=owner.url,body["tabID"] as? String==owner.id,
              let revision=body["revision"] as? Int,let raw=body["raw"] as? String,
              let token=body["token"] as? String else{
            reply(["error":"当前文稿无法保存副本，请重新选择版本。"]);return
        }
        func sameDraft()->Bool {
            document===owner && owner.revision==revision && owner.url==original &&
            images.token==token && owner.raw?.utf8.elementsEqual(raw.utf8)==true && !inputComposing && editorPanelOpen
        }
        guard sameDraft() else{reply(["error":"当前文稿已变化，请重新选择版本。"]);return}
        modalBusy=true
        let selected=pickVersionCopyDestination(original)
        modalBusy=false
        guard let selected else{reply(["cancelled":true]);return}
        guard sameDraft() else{reply(["error":"当前文稿已变化，请重新选择版本。"]);return}
        let target=selected.standardizedFileURL.resolvingSymlinksInPath()
        guard !documents.contains(where:{$0.url?.standardizedFileURL.resolvingSymlinksInPath()==target}) else{
            reply(["error":"请选择其他位置，副本不能覆盖已打开的文稿。"]);return
        }
        do{
            try FileStore.atomicWrite(Data(raw.utf8),to:target,baseline:nil)
            reply([:])
        }catch{
            reply(["error":"副本保存失败，当前编辑仍保留。\(error.localizedDescription)"])
        }
    }
    private func pickVersionCopyDestination(_ original:URL)->URL? {
        let panel=NSSavePanel()
        panel.title="保留恢复前的当前稿"
        panel.message="保存独立的 Markdown 副本后，才会将历史版本恢复到编辑器。"
        panel.directoryURL=original.deletingLastPathComponent()
        panel.nameFieldStringValue=original.deletingPathExtension().lastPathComponent+"（恢复前副本）.md"
        panel.allowedContentTypes=[UTType(filenameExtension:"md") ?? .plainText]
        panel.canCreateDirectories=true
        return panel.runModal() == .OK ? panel.url : nil
    }
    func versionRequest(_ body:[String:Any]) {
        guard let id=body["id"] as? String else{return}
        func reply(_ value:[String:Any]){var result=value;result["type"]="documentData";result["id"]=id;send(result)}
        guard let url=fileURL else{reply(["error":"请先保存文稿，再使用版本历史。"]);return}
        do {
            if body["operation"] as? String == "read" {
                guard body["token"] as? String==images.token,let version=body["version"] as? String else{throw CocoaError(.fileReadNoPermission)}
                reply(["raw":try FileStore.decode(versionStore.read(version,document:url)),"token":images.token])
            }else {
                let entries=versionStore.list(url).map{["id":$0.id,"date":ISO8601DateFormatter().string(from:$0.date),"bytes":$0.bytes] as [String:Any]}
                reply(["items":entries,"token":images.token])
            }
        }catch{reply(["error":"无法读取这个版本：\(error.localizedDescription)"])}
    }
}
