import AppKit
import WebKit
import PDFKit
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let renderer = PDFRenderer()
let pairs = Array(CommandLine.arguments.dropFirst())
var results = [[String:Any]]()
func next(_ index:Int) {
    if index == pairs.count {
        let data = try! JSONSerialization.data(withJSONObject:results,options:[.prettyPrinted,.sortedKeys])
        try! data.write(to:URL(fileURLWithPath:".build/pdf-results.json"));print("Native PDF checks passed: \(results.count) documents");exit(0)
    }
    let input=URL(fileURLWithPath:pairs[index]),output=URL(fileURLWithPath:pairs[index+1])
    do {
        try FileManager.default.createDirectory(at:output.deletingLastPathComponent(),withIntermediateDirectories:true)
        let html=try String(contentsOf:input,encoding:.utf8)
        renderer.render(html:html,to:output) { result in
            do {
                try result.get()
                guard let document=PDFDocument(url:output),document.pageCount>=2 else { fatalError("Expected paginated PDF") }
                let text=(0..<document.pageCount).compactMap{document.page(at:$0)?.string}.joined(separator:"\n").precomposedStringWithCompatibilityMapping
                guard text.contains("原样保存"),text.contains("把流程"),text.contains("功能") else { fatalError("Missing exported content: \(text.prefix(500))") }
                if input.lastPathComponent == "long-table.html" {
                    for row in 0..<120 { let marker=String(format:"ROW-%03d",row);guard text.components(separatedBy:marker).count == 2 else {fatalError("Missing or duplicated table row \(marker)")} }
                    // The system font maps simplified 长 to its radical glyph
                    // in PDF extraction. Check the stable remainder of the label.
                    guard text.components(separatedBy:"表字段").count >= 4 else {fatalError("Table headers should repeat across pages")}
                }
                if input.lastPathComponent == "complex-table.html" {
                    var continuations=0
                    for index in 0..<document.pageCount {
                        let content=document.page(at:index)?.string ?? ""
                        if content.contains("CROW-") || content.contains("TALL-") {
                            continuations+=1
                            for heading in ["GRID-ID","GRID-BAND","GRID-TEXT","GRID-END"] {
                                guard content.components(separatedBy:heading).count==2 else{fatalError("Page \(index+1) lacks exactly one \(heading)")}
                            }
                        }
                    }
                    guard continuations>=3 else{fatalError("Complex table must span multiple pages")}
                    for (prefix,count) in [("CROW",38),("TALL",52)]{
                        for row in 0..<count {
                            let marker=String(format:"%@-%03d",prefix,row)
                            guard text.components(separatedBy:marker).count==2 else{fatalError("Missing or duplicated complex table content \(marker)")}
                        }
                    }
                }
                let bounds=document.page(at:0)!.bounds(for:.mediaBox)
                if input.lastPathComponent=="print-running.html" {
                    guard abs(bounds.width-792)<2,abs(bounds.height-612)<2 else{fatalError("Expected US Letter landscape")}
                    var continuationPages=0
                    for index in 0..<document.pageCount {
                        let page=document.page(at:index)!
                        let header=page.selection(for:CGRect(x:0,y:bounds.height-28,width:bounds.width,height:28))?.string ?? ""
                        let footer=page.selection(for:CGRect(x:0,y:0,width:bounds.width,height:28))?.string ?? ""
                        guard header.contains("PrintTest"),footer.contains("\(index+1) / \(document.pageCount)") else{
                            fatalError("Page \(index+1) running marks outside the margins: \(header) / \(footer)")
                        }
                        let content=page.string ?? ""
                        if content.contains("PRINT-ROW-"){
                            continuationPages+=1
                            guard content.components(separatedBy:"GRID-ID").count==2 else{fatalError("Missing or duplicate table header on page \(index+1)")}
                        }
                    }
                    guard continuationPages>=2 else{fatalError("Expected a multi-page table")}
                    for row in 0..<60{
                        guard text.components(separatedBy:String(format:"PRINT-ROW-%02d",row)).count==2 else{fatalError("Missing or duplicate print row \(row)")}
                    }
                }else{
                    guard abs(bounds.width-595.28)<2,abs(bounds.height-841.89)<2 else{fatalError("Expected A4 pages")}
                }
                results.append(["input":input.path,"output":output.path,"pages":document.pageCount,"width":bounds.width,"height":bounds.height,"textCharacters":text.count]);next(index+2)
            }catch{fputs("PDF failed: \(error)\n",stderr);exit(1)}
        }
    } catch { fputs("Input failed: \(error)\n",stderr);exit(1) }
}
DispatchQueue.main.async { next(0) }
app.run()
