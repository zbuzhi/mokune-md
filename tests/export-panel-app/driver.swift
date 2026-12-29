import PDFKit
setbuf(stdout,nil)
var qaCloseResponse:NSApplication.ModalResponse = .alertSecondButtonReturn
var qaExportTarget:URL?,qaRevealedExport:URL?
var qaExportSaveMessage:String?,qaExportClosePrompts=0
var qaExportCloseChoice:NSApplication.ModalResponse = .alertFirstButtonReturn
let qaExportPasteboard=NSPasteboard.withUniqueName()
var qaPrintOpened=false
func qaInspectPrint(_ operation:NSPrintOperation)->Bool{
  qaCheck(operation.showsPrintPanel && operation.jobTitle=="打印验收","print action builds the native print panel for this document")
  qaCheck(operation.printInfo.orientation == .landscape,"print dialog adopts the preview orientation")
  let paper=operation.printInfo.paperSize
  qaCheck(abs(paper.width-841.89)<1 && abs(paper.height-595.28)<1,"native print job keeps the preview's A4 landscape dimensions")
  var range=NSRange(location:0,length:0)
  qaCheck(operation.view?.knowsPageRange(&range)==true && range.length==1,"only the selected page reaches the native print job")
  qaPrintOpened=true
  return false // The harness never runs the print operation or contacts a printer.
}
let qaRoot=URL(fileURLWithPath:ProcessInfo.processInfo.arguments[1],isDirectory:true)
func qaCheck(_ value:Bool,_ message:String){guard value else{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
func qaPause()async{try? await Task.sleep(nanoseconds:100_000_000)}
@MainActor func qaJS(_ owner:AppDelegate,_ script:String)async throws->Any?{try await withCheckedThrowingContinuation{c in owner.webView.evaluateJavaScript(script){v,e in if let e=e{c.resume(throwing:e)}else{c.resume(returning:v)}}}}
@MainActor func qaWait(_ owner:AppDelegate,_ script:String)async throws{
  var lastPhase:ExportJob.Phase?
  for _ in 0..<200{
    if let job=owner.exportJob,job.isPreview,job.phase != lastPhase {
      lastPhase=job.phase;print("PDF preview:",job.phase)
    }
    if try await qaJS(owner,script) as? Bool==true{return}
    await qaPause()
  }
  throw NSError(domain:"Export QA: "+script,code:1)
}
@MainActor func qaKey(_ owner:AppDelegate,_ chars:String,_ flags:NSEvent.ModifierFlags,_ code:UInt16)->NSEvent{NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:flags,timestamp:0,windowNumber:owner.window.windowNumber,context:nil,characters:chars,charactersIgnoringModifiers:chars,isARepeat:false,keyCode:code)!}
// Measure the displayed PNG at its native resolution without a second WebKit canvas.
func hasPreviewMargins(_ source:String)->Bool{
  let prefix="data:image/png;base64,"
  guard source.hasPrefix(prefix),let data=Data(base64Encoded:String(source.dropFirst(prefix.count))),
        let bitmap=NSBitmapImageRep(data:data),
        let background=bitmap.colorAt(x:0,y:0)?.usingColorSpace(.sRGB)?.redComponent else{return false}
  let w=bitmap.pixelsWide,h=bitmap.pixelsHigh
  guard w>0,h>0,abs(Double(w)/Double(h)-210.0/297.0)<0.002 else{return false}
  // The first heading starts next to the 14 mm left and top margins of A4.
  for y in stride(from:h*12/297,to:h*30/297,by:2){
    for x in stride(from:w*12/210,to:w*21/210,by:2){
      if let red=bitmap.colorAt(x:x,y:y)?.usingColorSpace(.sRGB)?.redComponent,abs(red-background)*255>48{return true}
    }
  }
  return false
}
@MainActor func checkPDFPreview(_ owner:AppDelegate)async throws{
  let sample=DocumentSession(id:"preview-qa")
  let rows=(1...80).map{String(format:"| ITEM-%03d | 物料批次 | %d |",$0,$0*3)}.joined(separator:"\n")
  let markdown="""
  <!-- pagebreak -->

  # 采购清单文稿

  中文行文与页面

  [查看附录](#appendix) · [资料索引](https://example.com/inventory)

  <!-- pagebreak -->

  <!-- pagebreak -->

  ## 本次询价

  | 编号 | 名称 | 数量 |
  | --- | --- | ---: |
  \(rows)

  <!-- pagebreak -->

  ## Appendix

  END-OF-DOCUMENT

  <!-- pagebreak -->
  """
  sample.name="打印验收.md";sample.raw=markdown;sample.dirty=true
  owner.send(["type":"pdfPreviewAvailable"])
  owner.documents=[sample];owner.activateDocument(sample)
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('END-OF-DOCUMENT')")
  let shown="""
  (()=>{
    const image=document.querySelector('.pdf-canvas img');
    return document.querySelector('#export-panel').open && image?.complete && image.naturalWidth>0 &&
      image.currentSrc===image.src && !document.querySelector('#export-panel [data-print]').disabled;
  })()
  """
  let setRange="value=>{let input=document.querySelector('#export-panel [name=pages]');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}))}"
  owner.showExport()
  try await qaWait(owner,"document.querySelector('#export-panel').open")
  qaCheck((try await qaJS(owner,"document.querySelector('#export-settings').hidden") as? Bool)==true,"Cmd-P starts with a clean, collapsed preview")
  _ = try await qaJS(owner,"document.querySelector('#export-panel [data-details]').click();document.querySelector('#export-panel [name=running]').click()")
  print("Waiting for the first paginated preview")
  try await qaWait(owner,shown)
  print("Checking the displayed first page and its source PDF")
  let source=try await qaJS(owner,"document.querySelector('.pdf-canvas img').currentSrc") as? String
  qaCheck(hasPreviewMargins(source ?? ""),"preview scales page content to the actual paper margins")
  guard let original=owner.exportJob?.prepared?.url,let pdf=PDFDocument(url:original),pdf.pageCount>=3 else{
    throw NSError(domain:"No paginated preview",code:1)
  }
  let cached=try Data(contentsOf:original)
  qaCheck(owner.exportJob?.phase == .previewing && owner.exportJob?.prepared?.layout.useEditorWidth==false,"a full paper-width PDF exists before choosing a destination")
  let links=pdf.page(at:0)?.annotations ?? []
  let first=pdf.page(at:0)?.string ?? ""
  qaCheck(first.contains("资料索引") && pdf.page(at:1)?.string?.contains("物料批次")==true,"Chinese PDF text remains searchable")
  qaCheck(first.contains("打印验收") && first.contains("采购清单文稿") && first.contains("中文行文与页面"),
          "running title, heading and body copy as the original Chinese characters")
  qaCheck(!pdf.findString("中文行文与页面",withOptions:[]).isEmpty,"PDFKit finds Chinese words without radical substitutions")
  qaCheck(links.contains{($0.action as? PDFActionURL)?.url?.host == "example.com"},"PDF external link has a clickable URL annotation")
  qaCheck(links.contains{($0.destination ?? ($0.action as? PDFActionGoTo)?.destination)?.page === pdf.page(at:pdf.pageCount-1)},"internal link navigates to the last heading")
  qaCheck(pdf.outlineRoot?.child(at:0)?.numberOfChildren==2,"nested heading bookmarks are available in PDFKit")
  qaCheck(pdf.page(at:0)?.string?.contains("ITEM-")==false && pdf.page(at:1)?.string?.contains("ITEM-001")==true,"consecutive manual breaks start a new page once without a blank page")
  qaCheck(pdf.page(at:pdf.pageCount-1)?.string?.contains("ITEM-")==false && pdf.page(at:pdf.pageCount-1)?.string?.contains("END-OF-DOCUMENT")==true,"last section starts on its own page without a trailing blank page")
  if let current=owner.exportJob?.prepared{
    for range in [[0],[-1],[1,pdf.pageCount+1]]{
      qaCheck((try? current.data(pages:range))==nil,"invalid page positions cannot fall back to saving everything")
    }
    let excerpt=PDFDocument(data:try current.data(pages:[2,pdf.pageCount]))
    qaCheck(excerpt?.outlineRoot?.numberOfChildren==2 && excerpt?.outlineRoot?.child(at:1)?.label=="Appendix","surviving bookmarks keep their order if a parent page is omitted")
  }
  _ = try await qaJS(owner,"document.querySelector('#export-panel [data-next]').click()")
  try await qaWait(owner,"document.querySelector('.pdf-canvas img').alt.startsWith('第 2 页') && document.querySelector('.pdf-canvas').getAttribute('aria-busy')==='false'")
  qaCheck(owner.exportJob?.prepared?.url==original,"flipping pages reuses the prepared PDF")
  qaExportTarget=qaRoot.appendingPathComponent("全部.pdf")
  _ = try await qaJS(owner,"document.querySelector('#export-panel [type=submit]').click()")
  try await qaWait(owner,"!document.querySelector('#reveal-export').hidden && !document.querySelector('#export-panel').open")
  qaCheck(try Data(contentsOf:qaExportTarget!)==cached,"full saved file is byte-for-byte identical to the preview")
  qaCheck(!FileManager.default.fileExists(atPath:original.path),"temporary preview is removed after saving")

  owner.showExport();try await qaWait(owner,shown)
  _ = try await qaJS(owner,"document.querySelector('#export-panel [data-details]').click();(\(setRange))('1，3')")
  qaExportTarget=qaRoot.appendingPathComponent("选页.pdf")
  _ = try await qaJS(owner,"document.querySelector('#export-panel [type=submit]').click()")
  for _ in 0..<80{if owner.lastExportURL==qaExportTarget{break};await qaPause()}
  let selected=PDFDocument(url:qaExportTarget!)
  qaCheck(selected?.pageCount==2 && selected?.page(at:0)?.string==pdf.page(at:0)?.string && selected?.page(at:1)?.string==pdf.page(at:2)?.string,"nonconsecutive pages match the original, including printed page numbers")
  qaCheck(qaExportSaveMessage?.contains("已选 2 页")==true,"save sheet identifies page subset")
  qaCheck(selected?.string?.contains("END-OF-DOCUMENT")==false,"unselected page content is absent")
  qaCheck(selected?.page(at:0)?.annotations.contains{($0.action as? PDFActionURL)?.url?.host=="example.com"}==true,"range export retains valid external links")
  qaCheck(selected?.page(at:0)?.annotations.count==1 && selected?.outlineRoot?.child(at:0)?.numberOfChildren==0,"range export removes destinations and bookmarks from omitted pages")
  let lastSaved=owner.lastExportURL

  owner.showExport();try await qaWait(owner,"document.querySelector('#export-panel').open")
  _ = try await qaJS(owner,"document.querySelector('#export-panel [data-details]').click();(()=>{let f=document.querySelector('#export-panel [name=orientation]');f.value='landscape';f.dispatchEvent(new Event('change',{bubbles:true}))})()")
  try await qaWait(owner,shown)
  let temporary=owner.exportJob!.prepared!.url
  _ = try await qaJS(owner,"(\(setRange))('2');document.querySelector('#export-panel [data-print]').click()")
  for _ in 0..<80{if qaPrintOpened && !owner.exportBusy{break};await qaPause()}
  qaCheck(qaPrintOpened && !owner.exportBusy && owner.lastExportURL==lastSaved,"print cancellation does not replace the last successful save")
  qaCheck(!FileManager.default.fileExists(atPath:temporary.path),"cancelled print releases temporary files")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==markdown && sample.dirty,"preview, save and print preserve the unsaved Markdown")
  let fit=DocumentSession(id:"fit-qa")
  fit.name="单页清单.md"
  fit.raw="# 单页检查\n\n"+(1...34).map{"- 交付记录 ITEM-\($0)"}.joined(separator:"\n")+"\n\n[签收人 SIGNED](https://example.com)"
  owner.documents=[fit];owner.activateDocument(fit)
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('SIGNED')")
  owner.showExport()
  try await qaWait(owner,"document.querySelector('#export-panel').open")
  let chooseScale="""
  value=>{
   const f=document.querySelector('#export-panel form').elements;
   f.orientation.value='portrait';f.paper.value='a4';f.margin.value='14';f.scale.value=value;
   f.scale.dispatchEvent(new Event('change',{bubbles:true}));
  }
  """
  _ = try await qaJS(owner,"document.querySelector('#export-panel [data-details]').click();(\(chooseScale))('100')")
  try await qaWait(owner,shown)
  qaCheck(owner.exportJob?.prepared.flatMap{PDFDocument(url:$0.url)?.pageCount}==2,"the unscaled delivery sheet has a short second page")
  _ = try await qaJS(owner,"(\(chooseScale))('fit')")
  try await qaWait(owner,shown)
  let percent=owner.pdfRenderer.scalePercent
  qaCheck((80..<100).contains(percent),"fit uses the largest readable whole percentage")
  qaCheck((try await qaJS(owner,"document.querySelector('#export-panel [data-layout]').textContent.includes('\(percent)%')") as? Bool)==true,"preview reports the effective scale")
  let fitted=PDFDocument(url:owner.exportJob!.prepared!.url)!
  qaCheck(fitted.pageCount==1 && fitted.string?.contains("SIGNED")==true && fitted.string?.contains("ITEM-34")==true,"one-page fit keeps the signature and all items")
  qaCheck(fitted.page(at:0)?.annotations.first?.bounds.minY ?? 0 > 38,"fitted link stays above the bottom margin")
  _ = try await qaJS(owner,"document.querySelector('#export-panel [data-cancel]').click()")
  try await qaWait(owner,"!document.querySelector('#export-panel').open")
  let split=DocumentSession(id:"explicit-break")
  split.raw="FIRST-PAGE\n\n<!-- pagebreak -->\n\nNEXT-PAGE"
  owner.documents=[split];owner.activateDocument(split)
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('NEXT-PAGE')")
  owner.showExport()
  try await qaWait(owner,"document.querySelector('#export-panel').open")
  _ = try await qaJS(owner,"(\(chooseScale))('fit')")
  try await qaWait(owner,shown)
  qaCheck(owner.pdfRenderer.scalePercent==100 && owner.exportJob?.prepared.flatMap{PDFDocument(url:$0.url)?.pageCount}==2,"a deliberate page break always wins over automatic fitting")
  _ = try await qaJS(owner,"document.querySelector('#export-panel [data-cancel]').click()")
  try await qaWait(owner,"!document.querySelector('#export-panel').open")
  let tooLong=DocumentSession(id:"page-limit")
  tooLong.raw=Array(repeating:"分页校验",count:301).joined(separator:"\n\n<!-- pagebreak -->\n\n")
  owner.documents=[tooLong];owner.activateDocument(tooLong)
  try await qaWait(owner,"window.mokune.snapshot().raw.startsWith('分页校验')")
  owner.showExport()
  try await qaWait(owner,"document.querySelector('#export-panel .pdf-notice').textContent.includes('300 页')")
  qaCheck(!owner.exportBusy && owner.lastExportURL==lastSaved,"a document over 300 pages stops with an actionable inline error")
  owner.closeWindow()
  try await qaWait(owner,"!document.querySelector('#export-panel').open")
}
func searchHarnessReady(_ owner:AppDelegate){Task{@MainActor in
 do{
  let defaults=UserDefaults(suiteName:"local.mokune.search-qa")!;defaults.removePersistentDomain(forName:"local.mokune.search-qa")
  defaults.set(try JSONSerialization.data(withJSONObject:["quickOpen":"Mod-p","format.bold":"Mod-Alt-y"]),forKey:"Mokune.Keybindings")
  owner.installKeybindings();owner.publishKeybindings()
  qaCheck(owner.shortcutStore?.commands["Mod-p"]=="export"&&owner.shortcutStore?.commands["Mod-Control-o"]=="quickOpen","Cmd-P exports and quick-open keeps a conflict-free alternative")
  qaCheck(owner.shortcutStore?.commands["Mod-Alt-y"]=="format.bold","old quick-open preference migrates without clearing unrelated custom keys")
  let menus=NSApp.mainMenu!.items.compactMap{$0.submenu}.flatMap{$0.items}
  qaCheck(menus.contains{ $0.action == #selector(AppDelegate.showExport) && $0.keyEquivalent=="p" && $0.keyEquivalentModifierMask == .command },"real File menu displays Cmd-P for export")
  qaCheck(owner.shortcutStore?.commands["Mod-Shift-e"]=="exportPDF"&&owner.shortcutStore?.commands["Mod-Alt-Shift-e"]=="exportHTML","direct PDF and HTML shortcuts remain available")
  let raw="\u{feff}# Export\r\n\r\n中文 unsaved\n",document=DocumentSession(id:"export-qa")
  // Load a real draft so WebKit and the native close guard agree even after the draft timer fires.
  document.raw=raw;document.dirty=true
  owner.documents=[document];owner.activateDocument(document)
  try await qaWait(owner,"window.mokune.snapshot().raw.includes('中文 unsaved')")
  qaCheck(owner.handleShortcutEvent(qaKey(owner,"p",.command,35))==nil,"native Cmd-P is consumed once")
  try await qaWait(owner,"document.querySelector('#export-panel').open")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"export opens without saving or altering the active draft")
  owner.closeWindow();try await qaWait(owner,"!document.querySelector('#export-panel').open")
  qaCheck(owner.documents.count==1,"native Cmd-W closes export panel without closing the document")
  _ = try await qaJS(owner,"document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))")
  for _ in 0..<50{if owner.inputComposing{break};await qaPause()};_ = owner.handleShortcutEvent(qaKey(owner,"p",.command,35));await qaPause()
  qaCheck((try await qaJS(owner,"document.querySelector('#export-panel').open") as? Bool)==false,"Chinese candidates block the native export shortcut")
  _ = try await qaJS(owner,"document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))")
  for _ in 0..<50{if !owner.inputComposing{break};await qaPause()}
  owner.showExport();try await qaWait(owner,"document.querySelector('#export-panel').open");_ = try await qaJS(owner,"document.querySelector('#export-panel [data-cancel]').click()")
  qaCheck((try await qaJS(owner,"window.mokune.snapshot().raw") as? String)==raw,"cancel restores the editor with exact BOM and line endings")
  qaExportTarget=qaRoot.appendingPathComponent("导出 文件.html")
  owner.exportHTML()
  try await qaWait(owner,"!document.querySelector('#reveal-export').hidden")
  qaCheck(try String(contentsOf:qaExportTarget!,encoding:.utf8).contains("中文 unsaved"),"successful native write includes the captured draft and enables Finder")
  _ = try await qaJS(owner,"document.querySelector('#reveal-export').click()")
  for _ in 0..<50{if qaRevealedExport != nil{break};await qaPause()}
  qaCheck(qaRevealedExport == qaExportTarget,"Finder action uses the actual output selected in the save panel")
  qaCheck(qaExportSaveMessage?.contains(document.displayName+" · HTML")==true,"native destination confirmation identifies the source document and output")
  _ = try await qaJS(owner,"document.querySelector('#copy-export-path').click()")
  try await qaWait(owner,"document.querySelector('#export-status').textContent==='已复制导出路径'")
  let lastGood=qaExportTarget!
  qaCheck(qaExportPasteboard.string(forType:.string)==lastGood.path,"copy uses the native pasteboard with the actual Unicode and space-containing output path")

  let other=DocumentSession(id:"unrelated");other.raw="Other document";owner.documents.append(other);owner.publishTabs()
  owner.beginExport(["exportID":"waiting","tabID":document.id])
  owner.closeTab(["id":other.id])
  qaCheck(qaExportClosePrompts==0 && owner.exportJob?.id=="waiting" && owner.documents.count==1,"closing a different tab does not interrupt the source export")
  owner.closeTab(["id":document.id])
  qaCheck(qaExportClosePrompts==1 && owner.exportJob?.id=="waiting" && owner.documents.contains{$0===document},"wait keeps both the exporting tab and its export")
  qaExportCloseChoice = .alertSecondButtonReturn
  owner.closeTab(["id":document.id])
  qaCheck(qaExportClosePrompts==2 && !owner.exportBusy && owner.documents.contains{$0===document} && document.dirty && document.raw==raw,"cancel stops the export and returns to the ordinary unsaved-close guard")
  qaCheck(owner.lastExportURL==lastGood,"cancel retains the last successful output")

  let protected=qaRoot.appendingPathComponent("existing.pdf")
  let original=Data("Existing destination bytes".utf8);try original.write(to:protected);qaExportTarget=protected
  owner.beginExport(["exportID":"pdf-cancel","tabID":document.id])
  owner.writeExport(["format":"pdf","html":"<meta name=\"mokune-paper\" content=\"letter-landscape\"><meta name=\"mokune-margin\" content=\"20\"><article>PDF cancellation</article>","exportID":"pdf-cancel"])
  qaCheck(owner.exportJob?.phase == .writing && qaExportSaveMessage?.contains("US Letter 横向 · 边距 20 mm")==true,"PDF destination confirmation displays live layout and reaches native rendering")
  owner.cancelExport("pdf-cancel")
  owner.beginExport(["exportID":"new-job","tabID":document.id])
  owner.writeExport(["format":"html","html":"<p>Stale attempt</p>","exportID":"pdf-cancel"])
  await qaPause()
  let targetBytes=try Data(contentsOf:protected)
  qaCheck(owner.exportJob?.id=="new-job" && targetBytes==original,"cancelling PDF rendering preserves an existing target and stale work cannot finish a newer task")
  owner.cancelExport("new-job");qaCheck(owner.lastExportURL==lastGood,"repeated cancellations preserve the last successful path")

  try FileManager.default.removeItem(at:lastGood)
  _ = try await qaJS(owner,"document.querySelector('#reveal-export').click()")
  try await qaWait(owner,"document.querySelector('#reveal-export').hidden && document.querySelector('#copy-export-path').hidden")
  qaCheck(owner.lastExportURL == nil,"a missing exported file clears the action")
  try await checkPDFPreview(owner)
  owner.setKeybindings(["id":"new-version","overrides":["export":"Mod-Alt-p","quickOpen":"Mod-p"]]);owner.installKeybindings()
  qaCheck(owner.shortcutStore?.commands["Mod-p"]=="quickOpen"&&owner.shortcutStore?.commands["Mod-Alt-p"]=="export","one-time migration preserves intentional customizations made after upgrade")
  defaults.removePersistentDomain(forName:"local.mokune.search-qa");print("Native export panel checks passed");exit(0)
 }catch{fputs("Native export QA failed: \(error)\n",stderr);exit(1)}
}}
let app=NSApplication.shared;app.setActivationPolicy(.accessory)
let delegate=AppDelegate();app.delegate=delegate
func qaLogBlockedExport(){
  // Only sample this disposable test process on a hosted runner.
  guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"]=="true" else{return}
  let trace=qaRoot.appendingPathComponent("export-sample.txt")
  let sampler=Process()
  sampler.executableURL=URL(fileURLWithPath:"/usr/bin/sample")
  sampler.arguments=[String(getpid()),"1","10","-file",trace.path]
  do {
    try sampler.run()
    sampler.waitUntilExit()
    let contents=try String(contentsOf:trace,encoding:.utf8)
    if let start=contents.range(of:"Call graph:"){
      let stack=contents[start.upperBound...].split(separator:"\n").dropFirst().prefix{ $0.hasPrefix("    +") }
      print(stack.prefix(80).joined(separator:"\n"))
    }
  } catch {print("No export stack available:",error)}
}
DispatchQueue.global().asyncAfter(deadline:.now()+120){
  fputs("Native export panel QA timed out\n",stderr)
  qaLogBlockedExport()
  _exit(1)
}
app.run()
