import AppKit
import UniformTypeIdentifiers

struct ExportJob {
    enum Phase { case preparing, rendering, previewing, choosing, writing }
    let id:String,tabID:String,name:String,imageBase:String
    let root:URL?,scope:URL?
    var phase:Phase = .preparing
    var isPreview=false
    var prepared:PDFPreview?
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
        exportJob=ExportJob(id:id,tabID:document.id,name:name,imageBase:images.base,root:root,scope:root.map{images.scope(for:$0)},isPreview:body["preview"] as? Bool==true)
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
        let inline=exportJob?.isPreview==true
        finishExport(id,["error":message])
        guard !inline,!modalBusy else{return}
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
        if job.isPreview{cancelExport(job.id);return true}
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
    func preparePDFPreview(_ body:[String:Any]){
        guard let job=exportJob,job.isPreview,job.phase == .preparing,job.id==body["exportID"] as? String else{return}
        guard let html=body["html"] as? String,html.utf8.count<=100*1024*1024 else{
            exportFailed("预览内容无效或过大。",id:job.id);return
        }
        do{
            let pdf=try PDFPreview(layout:PDFPageLayout(html:html))
            exportJob?.prepared=pdf;exportJob?.phase = .rendering
            let firstPage=body["page"] as? Int ?? 1
            pdfRenderer.render(html:html,to:pdf.url){[weak self] result in
                guard let self=self,self.exportJob?.id==job.id else{return}
                do{
                    try result.get()
                    self.exportJob?.phase = .previewing
                    self.showPDFPage(id:job.id,page:firstPage)
                }catch{self.exportFailed(error.localizedDescription,id:job.id)}
            }
        }catch{exportFailed(error.localizedDescription,id:job.id)}
    }
    func showPDFPage(id:String,page:Int){
        guard let job=exportJob,job.id==id,job.phase == .previewing,let pdf=job.prepared else{return}
        pdf.page(page){[weak self] result in
            guard let self=self,self.exportJob?.id==id,self.exportJob?.phase == .previewing else{return}
            switch result{
            case .success(let page):
                self.send(["type":"pdfPreviewPage","exportID":id,"page":page.number,"total":page.total,
                           "scalePercent":self.pdfRenderer.scalePercent,
                           "image":"data:image/png;base64,"+page.image.base64EncodedString()])
            case .failure(let error):self.exportFailed(error.localizedDescription,id:id)
            }
        }
    }
    private func drainDeferredExport(_ id:String){
        DispatchQueue.main.asyncAfter(deadline:.now()+0.15){[weak self] in
            guard let self=self,self.exportJob?.id==id,let body=self.deferredExportWrite else{return}
            self.deferredExportWrite=nil;self.writeExport(body)
        }
    }
    func writeExport(_ body:[String:Any]){
        guard let job=exportJob,job.id==body["exportID"] as? String,deferredExportWrite==nil else{return}
        let prepared=job.phase == .previewing ? job.prepared:nil
        guard prepared != nil || (job.phase == .preparing && !job.isPreview) else{return}
        let html=body["html"] as? String ?? ""
        guard let format=body["format"] as? String,["html","pdf"].contains(format),
              prepared == nil ? (!html.isEmpty && html.utf8.count<=100*1024*1024) : (format=="pdf" && job.tabID==document.id) else{
            exportFailed("导出内容无效或过大。",id:job.id);return
        }
        guard !modalBusy,!composing,pendingAction==nil else{deferredExportWrite=body;drainDeferredExport(job.id);return}
        exportJob?.isPreview=false
        if prepared != nil && !(body["pages"] is [Int]){
            exportFailed("无法读取所选页码，请重新选择。",id:job.id);return
        }
        exportJob?.phase = .choosing
        let pages=body["pages"] as? [Int] ?? []
        if let pdf=prepared,body["print"] as? Bool==true{
            do{
                let operation=try pdf.printOperation(pages:pages,title:(job.name as NSString).deletingPathExtension)
                modalBusy=true;let printed=operation.run();modalBusy=false
                finishExport(job.id,["printed":printed,"cancelled":!printed])
                drainDeferredOpens()
            }catch{exportFailed(error.localizedDescription,id:job.id)}
            return
        }
        let panel=NSSavePanel();panel.canCreateDirectories=true
        panel.nameFieldStringValue=(job.name as NSString).deletingPathExtension+"."+format
        panel.allowedContentTypes=[format=="pdf" ? .pdf:.html]
        panel.title="导出 "+format.uppercased()
        let layout=prepared?.layout ?? PDFPageLayout(html:html)
        let range=pages.isEmpty ? "":" · 已选 \(pages.count) 页"
        panel.message=job.name+" · "+(format=="pdf" ? layout.description+range:"HTML · 浏览器阅读")
        modalBusy=true;let response=panel.runModal();modalBusy=false
        defer{drainDeferredOpens()}
        guard response == .OK,let target=panel.url else{finishExport(job.id,["cancelled":true]);return}
        guard !documents.contains(where:{$0.url?.standardizedFileURL.resolvingSymlinksInPath()==target.standardizedFileURL.resolvingSymlinksInPath()}) else{
            exportFailed("导出文件不能覆盖当前 Markdown 文稿。",id:job.id);return
        }
        exportJob?.phase = .writing
        send(["type":"exportProgress","exportID":job.id,"message":prepared != nil ? "正在保存 PDF…":format=="pdf" ? "正在排版 PDF…":"正在写入 HTML…"])
        let baseline=try? Data(contentsOf:target)
        func finish(_ result:Result<Void,Error>){
            guard self.exportJob?.id==job.id else{return}
            switch result {
            case .success:
                self.lastExportURL=target;self.finishExport(job.id,["format":format])
            case .failure(let error):self.exportFailed(error.localizedDescription,id:job.id)
            }
        }
        if let pdf=prepared{
            do{try FileStore.atomicWrite(pdf.data(pages:pages),to:target,baseline:baseline);finish(.success(()))}
            catch{finish(.failure(error))}
        }else if format=="html"{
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
