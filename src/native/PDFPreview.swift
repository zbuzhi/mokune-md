import AppKit
import ImageIO
import PDFKit
import UniformTypeIdentifiers

// The preview, saved document and print operation all use the same PDF.
// Only one display-sized page is sent across the WebKit bridge at a time.
final class PDFPreview {
    let layout: PDFPageLayout
    let url: URL
    private let directory: URL
    private let queue = DispatchQueue(label:"local.mokune.pdf-pages",qos:.userInitiated)
    private var pending: DispatchWorkItem?
    private var request = 0

    init(layout: PDFPageLayout) throws {
        self.layout = layout
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("mokune-print-\(UUID().uuidString)",isDirectory:true)
        url = directory.appendingPathComponent("preview.pdf")
        try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
    }
    deinit {
        pending?.cancel()
        try? FileManager.default.removeItem(at:directory)
    }
    private static func error(_ message:String)->NSError {
        NSError(domain:"Mokune.PDFPreview",code:1,userInfo:[NSLocalizedDescriptionKey:message])
    }
    struct Page {
        let number:Int, total:Int, image:Data
    }
    func page(_ number:Int,completion:@escaping (Result<Page,Error>)->Void){
        request+=1
        let token=request,file=url
        pending?.cancel()
        let work=DispatchWorkItem { [weak self] in
            guard self != nil else{return}
            let result=Result {try Self.render(file,number)}
            DispatchQueue.main.async { [weak self] in
                guard let self=self,self.request==token else{return}
                self.pending=nil
                completion(result)
            }
        }
        pending=work
        queue.async(execute:work)
    }
    private static func render(_ url:URL,_ number:Int)throws->Page {
        guard let document=CGPDFDocument(url as CFURL),document.numberOfPages>0 else{
            throw error("未能读取 PDF 预览。")
        }
        let index=min(document.numberOfPages,max(1,number))
        guard let page=document.page(at:index) else{throw error("未找到这一页。")}
        let bounds=page.getBoxRect(.mediaBox),ratio=1600/max(bounds.width,bounds.height)
        let width=Int((bounds.width*ratio).rounded()),height=Int((bounds.height*ratio).rounded())
        let area=CGRect(x:0,y:0,width:width,height:height)
        guard let ctx=CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:0,
            space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue) else{
            throw error("无法绘制 PDF 预览。")
        }
        ctx.setFillColor(CGColor(gray:1,alpha:1));ctx.fill(area)
        // Renderer pages are unrotated. Explicitly scale up to the Retina canvas.
        ctx.scaleBy(x:CGFloat(width)/bounds.width,y:CGFloat(height)/bounds.height)
        ctx.translateBy(x:-bounds.minX,y:-bounds.minY)
        ctx.drawPDFPage(page)
        let bytes=NSMutableData()
        guard let image=ctx.makeImage(),let output=CGImageDestinationCreateWithData(bytes,UTType.png.identifier as CFString,1,nil) else{
            throw error("无法生成 PDF 预览图。")
        }
        CGImageDestinationAddImage(output,image,nil)
        guard CGImageDestinationFinalize(output) else{throw error("无法完成 PDF 预览。")}
        return Page(number:index,total:document.numberOfPages,image:bytes as Data)
    }
    private func document(pages:[Int])throws->PDFDocument {
        guard let document=PDFDocument(url:url),document.pageCount>0 else{throw Self.error("预览已失效，请重新打开。")}
        let selected=Set(pages)
        guard selected.count<=300,selected.allSatisfy({$0>0 && $0<=document.pageCount}) else{
            throw Self.error("所选页码超出 PDF 的范围。")
        }
        if !selected.isEmpty && selected.count<document.pageCount{
            // PDFKit redirects destinations to neighbouring pages on removal.
            // Discard broken links and promote any surviving child bookmarks first.
            func omitted(_ destination:PDFDestination?)->Bool {
                guard let page=destination?.page else{return false}
                return !selected.contains(document.index(for:page)+1)
            }
            func prune(_ parent:PDFOutline){
                for i in (0..<parent.numberOfChildren).reversed(){
                    guard let child=parent.child(at:i) else{continue}
                    prune(child)
                    if omitted(child.destination ?? (child.action as? PDFActionGoTo)?.destination){
                        child.removeFromParent()
                        while child.numberOfChildren>0,let item=child.child(at:child.numberOfChildren-1){
                            item.removeFromParent()
                            parent.insertChild(item,at:i)
                        }
                    }
                }
            }
            if let root=document.outlineRoot{prune(root)}
            for number in selected{
                guard let page=document.page(at:number-1) else{continue}
                for link in page.annotations where omitted(link.destination ?? (link.action as? PDFActionGoTo)?.destination){
                    page.removeAnnotation(link)
                }
            }
            for index in (0..<document.pageCount).reversed() where !selected.contains(index+1){
                document.removePage(at:index)
            }
        }
        return document
    }
    func data(pages:[Int])throws->Data {
        if pages.isEmpty{return try Data(contentsOf:url,options:.mappedIfSafe)}
        guard let bytes=try document(pages:pages).dataRepresentation() else{throw Self.error("无法生成所选页面。")}
        return bytes
    }
    func printOperation(pages:[Int],title:String)throws->NSPrintOperation {
        let pdf=try document(pages:pages)
        let info=NSPrintInfo.shared.copy() as! NSPrintInfo
        info.paperSize=layout.paper
        info.orientation=layout.paper.width>layout.paper.height ? .landscape:.portrait
        info.topMargin=0;info.bottomMargin=0;info.leftMargin=0;info.rightMargin=0
        guard let operation=pdf.printOperation(for:info,scalingMode:.pageScaleDownToFit,autoRotate:true) else{
            throw Self.error("无法打开打印面板。")
        }
        operation.jobTitle=title
        operation.showsPrintPanel=true
        return operation
    }
}
