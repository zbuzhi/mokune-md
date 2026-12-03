import AppKit
import UniformTypeIdentifiers

struct ExportJob {
    enum Phase { case preparing, choosing, writing }
    let id:String,tabID:String,name:String,imageBase:String
    let root:URL?,scope:URL?
    var phase:Phase = .preparing
}

extension AppDelegate {
    func beginExport(_ body:[String:Any]){
        guard let id=body["exportID"] as? String else{return}
        guard ready,!composing,!modalBusy,pendingAction==nil,!allowClose,pendingTabCloses.isEmpty,
              !exportBusy,body["tabID"] as? String==document.id else{
            send(["type":"exportFinished","exportID":id,"error":"当前无法开始导出，请重试。","canReveal":lastExportURL != nil])
            return
        }
        let root=images.root
        let name=document.placeholder ? "写作札记.md":document.displayName
        exportJob=ExportJob(id:id,tabID:document.id,name:name,imageBase:images.base,root:root,scope:root.map{images.scope(for:$0)})
    }

    private func finishExport(_ id:String,_ outcome:[String:Any]){
        guard exportJob?.id==id else{return}
        exportJob=nil
        deferredExportWrite=nil
        var result=outcome
        result["type"]="exportFinished";result["exportID"]=id;result["canReveal"]=lastExportURL != nil
        send(result)
    }
    func exportFailed(_ message:String,id:String){
        guard exportJob?.id==id else{return}
        finishExport(id,["error":message])
        guard !modalBusy else{return}
        let alert=NSAlert();alert.messageText="导出未完成";alert.informativeText=message
        alert.addButton(withTitle:"好");alert.beginSheetModal(for:window)
    }
    func cancelExport(_ id:String){
        guard exportJob?.id==id,exportJob?.phase != .choosing else{return}
        finishExport(id,["cancelled":true])
        let readers=exportReaders.values;exportReaders.removeAll()
        for reader in readers{reader.cancel()}
        pdfRenderer.cancel()
    }
    func confirmExportClose()->Bool{
        guard let job=exportJob else{return true}
        guard !modalBusy,job.phase != .choosing else{return false}
        let alert=NSAlert();alert.messageText="正在导出「\(job.name)」"
        alert.informativeText="你可以继续等待，或取消这次导出并继续关闭。"
        alert.addButton(withTitle:"继续等待").keyEquivalent="\u{1b}"
        alert.addButton(withTitle:"取消导出并关闭").keyEquivalent=""
        modalBusy=true;let response=alert.runModal();modalBusy=false
        guard response == .alertSecondButtonReturn else{return false}
        cancelExport(job.id);return true
    }
    func readExportImages(_ body:[String:Any]){
        guard let id=body["id"] as? String else{return}
        guard let job=exportJob,job.id==body["exportID"] as? String,job.phase == .preparing,
              let list=body["images"] as? [[String:Any]],body["imageBase"] as? String==job.imageBase else{
            send(["type":"exportImages","id":id,"error":"导出已取消或图片范围已变化。"]);return
        }
        let reader=ExportAssetReader();exportReaders[id]=reader
        reader.read(list,root:job.root,allowedRoot:job.scope){result in
            self.exportReaders.removeValue(forKey:id)
            guard self.exportJob?.id==job.id else{return}
            switch result {
            case .success(let data):self.send(["type":"exportImages","id":id,"images":data])
            case .failure(let error):self.send(["type":"exportImages","id":id,"error":error.localizedDescription])
            }
        }
    }
    private func exportPath()->URL?{
        guard let url=lastExportURL else{return nil}
        let values=try? URL(fileURLWithPath:url.path).resourceValues(forKeys:[.isRegularFileKey])
        guard values?.isRegularFile==true else{
            lastExportURL=nil
            send(["type":"exportPathUnavailable","message":"导出的文件已移动或删除。"])
            return nil
        }
        return url
    }
    func revealExport(){
        guard !exportBusy,!composing,let url=exportPath() else{return}
        NSWorkspace.shared.activateFileViewerSelecting([url])
    }
    func copyExportPath(_ body:[String:Any],to pasteboard:NSPasteboard = .general){
        guard let id=body["id"] as? String else{return}
        guard !exportBusy,!composing,let url=exportPath() else{
            send(["type":"clipboardResult","id":id,"error":"当前没有可复制的导出路径。"]);return
        }
        copyDocumentText(["id":id,"text":url.path],to:pasteboard)
    }
    private func drainDeferredExport(_ id:String){
        DispatchQueue.main.asyncAfter(deadline:.now()+0.15){[weak self] in
            guard let self=self,self.exportJob?.id==id,let body=self.deferredExportWrite else{return}
            self.deferredExportWrite=nil;self.writeExport(body)
        }
    }
    func writeExport(_ body:[String:Any]){
        guard let job=exportJob,job.id==body["exportID"] as? String,job.phase == .preparing,deferredExportWrite==nil else{return}
        guard let html=body["html"] as? String,html.utf8.count<=100*1024*1024,
              let format=body["format"] as? String,["html","pdf"].contains(format) else{
            exportFailed("导出内容无效或过大。",id:job.id);return
        }
        guard !modalBusy,!composing,pendingAction==nil else{deferredExportWrite=body;drainDeferredExport(job.id);return}
        exportJob?.phase = .choosing
        let panel=NSSavePanel();panel.canCreateDirectories=true
        panel.nameFieldStringValue=(job.name as NSString).deletingPathExtension+"."+format
        panel.allowedContentTypes=[format=="pdf" ? .pdf:.html]
        panel.title="导出 "+format.uppercased()
        let layout=PDFPageLayout(html:html)
        panel.message=job.name+" · "+(format=="pdf" ? layout.description:"HTML · 浏览器阅读")
        modalBusy=true;let response=panel.runModal();modalBusy=false
        defer{drainDeferredOpens()}
        guard response == .OK,let target=panel.url else{finishExport(job.id,["cancelled":true]);return}
        guard !documents.contains(where:{$0.url?.standardizedFileURL.resolvingSymlinksInPath()==target.standardizedFileURL.resolvingSymlinksInPath()}) else{
            exportFailed("导出文件不能覆盖当前 Markdown 文稿。",id:job.id);return
        }
        exportJob?.phase = .writing
        send(["type":"exportProgress","exportID":job.id,"message":format=="pdf" ? "正在排版 PDF…":"正在写入 HTML…"])
        let baseline=try? Data(contentsOf:target)
        func finish(_ result:Result<Void,Error>){
            guard self.exportJob?.id==job.id else{return}
            switch result {
            case .success:
                self.lastExportURL=target;self.finishExport(job.id,["format":format])
            case .failure(let error):self.exportFailed(error.localizedDescription,id:job.id)
            }
        }
        if format=="html"{
            do{try FileStore.atomicWrite(Data(html.utf8),to:target,baseline:baseline);finish(.success(()))}
            catch{finish(.failure(error))}
        }else{
            let temporary=target.deletingLastPathComponent().appendingPathComponent(".mokune-export-\(UUID().uuidString).pdf")
            pdfRenderer.render(html:html,to:temporary){result in
                defer{try? FileManager.default.removeItem(at:temporary)}
                guard self.exportJob?.id==job.id else{return}
                do{try result.get();try FileStore.atomicWrite(Data(contentsOf:temporary),to:target,baseline:baseline);finish(.success(()))}
                catch{finish(.failure(error))}
            }
        }
    }
}
