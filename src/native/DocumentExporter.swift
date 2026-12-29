// Print metadata is produced by the local exporter. Parse only enumerated
// tokens, never arbitrary CSS or user-supplied dimensions.
import AppKit
import WebKit
import CoreGraphics
import CoreText

struct PDFPageLayout {
    let paper:CGSize
    let margin:CGFloat
    let description:String
    let runningTitle:String?
    let scale:CGFloat
    let useEditorWidth:Bool
    let fitSinglePage:Bool
    init(html:String){
        let head=html[..<(html.range(of:"</head>")?.lowerBound ?? html.endIndex)]
        let token=head.range(of:#"<meta name="mokune-paper" content="(?:a4|letter)-(?:portrait|landscape)">"#,options:.regularExpression).map{String(head[$0])} ?? "a4-portrait"
        let size=token.contains("letter-") ? CGSize(width:612,height:792) : CGSize(width:595.28,height:841.89)
        paper=token.contains("-landscape") ? CGSize(width:size.height,height:size.width) : size
        let match=head.range(of:#"<meta name="mokune-margin" content="(?:10|14|20|25)">"#,options:.regularExpression).map{String(head[$0])} ?? ""
        let millimeters=[10,14,20,25].first{match.contains("content=\"\($0)\"")}
        margin=millimeters.map{CGFloat($0)*72/25.4} ?? 40
        let percent=[80,90,100,110,120].first{head.contains("<meta name=\"mokune-scale\" content=\"\($0)\">")}
        fitSinglePage=head.contains(#"<meta name="mokune-scale" content="fit">"#)
        useEditorWidth=percent==nil && !fitSinglePage
        scale=0.75*CGFloat(percent ?? 100)/100
        let light=head.contains(#"<meta name="mokune-light-print" content="on">"#)
        let running=head.contains(#"<meta name="mokune-running-marks" content="on">"#)
        var title="文稿"
        if running,let tag=head.range(of:#"<title>[^<]*</title>"#,options:.regularExpression){
            title=String(head[tag].dropFirst(7).dropLast(8))
            for (escaped,plain) in [("&lt;","<"),("&gt;",">"),("&quot;","\""),("&#39;","'"),("&amp;","&")]{
                title=title.replacingOccurrences(of:escaped,with:plain)
            }
            title=String(title.split(whereSeparator:{$0.isWhitespace}).joined(separator:" ").prefix(140))
        }
        runningTitle=running ? (title.isEmpty ? "文稿":title):nil
        let scaling=percent.map{" · \($0)%"} ?? (fitSinglePage ? " · 尽量排成一页":"")
        description=(token.contains("letter-") ? "US Letter":"A4")+(token.contains("-landscape") ? " 横向":" 纵向")+" · 边距 \(millimeters ?? 14) mm"+scaling+(light ? " · 浅色打印":"")+(running ? " · 标题与页码":"")
    }
}

final class PDFRenderer: NSObject, WKNavigationDelegate {
    private var webView: WKWebView?
    private var host: NSWindow?
    private var output: URL?
    private var completion: ((Result<Void, Error>) -> Void)?
    private var timeout: DispatchWorkItem?
    private var generation = 0
    private var paper = CGSize(width:595.28,height:841.89)
    private var margin: CGFloat = 40
    private var runningTitle: String?
    private var scale: CGFloat = 0.75
    private var useEditorWidth=true
    private var fitSinglePage=false
    private let minimumFit=80
    private var pageWidth:CGFloat{(paper.width-2*margin)/scale}
    var scalePercent:Int{Int((scale/0.75*100).rounded())}
    private var annotations=[Int:[[String:Any]]]()
    func cancel(){finish(.failure(CancellationError()))}
    func render(html: String, to url: URL, completion: @escaping (Result<Void, Error>) -> Void) {
        let layout=PDFPageLayout(html:html);paper=layout.paper;margin=layout.margin;runningTitle=layout.runningTitle
        scale=layout.scale;useEditorWidth=layout.useEditorWidth;fitSinglePage=layout.fitSinglePage
        generation += 1; let current = generation
        self.output = url; self.completion = completion
        let config = WKWebViewConfiguration(); config.websiteDataStore = .nonPersistent()
        // Reserve enough offscreen width to measure reflow without reloading
        // fonts, images or diagrams. Only the chosen paper width is captured.
        let width = fitSinglePage ? pageWidth*100/CGFloat(minimumFit) : pageWidth
        let view = WKWebView(frame:NSRect(x:0,y:0,width:width,height:1100),configuration:config)
        view.navigationDelegate = self; self.webView = view
        let host = NSWindow(contentRect:NSRect(x:-10000,y:-10000,width:width,height:1100),styleMask:[.borderless],backing:.buffered,defer:false)
        host.contentView = view; self.host = host
        let task = DispatchWorkItem { [weak self] in if let self = self, self.generation == current { self.finish(.failure(Self.failure("PDF 排版超时，请重试或导出 HTML。"))) } }
        timeout = task; DispatchQueue.main.asyncAfter(deadline:.now()+90,execute:task)
        view.loadHTMLString(html,baseURL:nil)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard self.webView === webView else { return }; let current = generation
        let pageHeight = (paper.height-2*margin)/scale
        let script = #"""
        const article=document.querySelector('article');
        let limit=pageHeight,percent=100;
        if(fit)document.body.style.width=pageWidth+'px';
        const style=document.createElement('style');
        style.textContent='.document{width:'+(editorWidth?'min(100%,var(--line-width))':'100%')+'!important;max-width:none!important;margin:0 auto!important}'+
          'img,.export-diagram svg{max-height:'+Math.max(100,pageHeight-74)+'px!important}'+
          'pre{white-space:pre-wrap!important}th,td{overflow-wrap:break-word}th{word-break:keep-all}'+
          'figure.document-image{max-height:none}';
        // In Quartz PDFs some PingFang glyphs map to radical code points on copy.
        // Limit the alternate system font to Han characters in the PDF only.
        style.textContent+=`
          @font-face{font-family:MokuneHan;src:local("STXihei"),local("STHeiti");font-weight:400;unicode-range:U+3400-9FFF,U+F900-FAFF}
          @font-face{font-family:MokuneHan;src:local("STHeiti");font-weight:700;unicode-range:U+3400-9FFF,U+F900-FAFF}
          body{font-family:MokuneHan,var(--body-font,system-ui)}
          h1,h2,h3,h4,h5,h6{font-family:MokuneHan,var(--heading-font,system-ui)}
          pre,code{font-family:MokuneHan,ui-monospace,"SF Mono",Menlo,monospace}
        `;
        document.head.append(style);
        await Promise.all([...document.images].map(image=>image.decode()));
        article.getBoundingClientRect();
        await document.fonts.ready;
        for(const table of article.querySelectorAll('table')){
          if(table.getBoundingClientRect().width>table.parentElement.clientWidth+1){
            table.style.cssText+=';width:100%!important;table-layout:fixed!important';
            for(const cell of table.querySelectorAll('td,th'))cell.style.cssText+=';padding-inline:4px;white-space:normal;word-break:normal;overflow-wrap:anywhere';
          }
        }
        for(const node of article.querySelectorAll('.export-math .katex-display')){
          const formula=node.querySelector('.katex-html');
          if(!formula)continue;
          const widths=[...formula.children].map(part=>part.getBoundingClientRect().width);
          let width=widths.reduce((sum,w)=>sum+w,0);
          const available=node.clientWidth;
          if(width>available*1.28&&widths.length>1){
            // KaTeX already groups terms at safe break points between operators.
            formula.style.whiteSpace='normal';
            width=Math.max(...widths);
          }
          if(width>available&&available>0)node.style.fontSize=(parseFloat(getComputedStyle(node).fontSize)*available/width*0.98)+'px';
        }
        if(fit&&!article.querySelector(':scope > .export-page-start')&&article.getBoundingClientRect().bottom>limit){
          const fits=value=>{
            document.body.style.width=pageWidth*100/value+'px';
            return article.getBoundingClientRect().bottom<=pageHeight*100/value;
          };
          // Only shrink if a single sheet is actually possible. Long reports
          // and deliberate page breaks retain their original type size.
          if(fits(minimumFit)){
            let lo=minimumFit,hi=100;
            while(hi-lo>1){
              const mid=Math.floor((lo+hi)/2);
              if(fits(mid))lo=mid;else hi=mid;
            }
            percent=lo;
          }
          document.body.style.width=pageWidth*100/percent+'px';
          limit=pageHeight*100/percent;
        }
        const height=Math.max(1,article.getBoundingClientRect().bottom);
        const protectedRanges=[];
        const protect=(top,bottom)=>{if(bottom-top<=limit&&bottom>top)protectedRanges.push({top,bottom});};
        const headings=[...article.querySelectorAll('h1,h2,h3,h4,h5,h6')];
        for(const node of article.querySelectorAll('.export-math,.export-diagram,.document-image,figcaption,img,table,tr,pre,blockquote,h1,h2,h3,h4,h5,h6')){
          const rect=node.getBoundingClientRect();
          if(node.matches('pre,blockquote')&&rect.height>limit*0.42)continue;
          if(node.matches('table')&&node.tHead&&rect.height>limit*.62)continue;
          protect(rect.top,rect.bottom);
          if(/^H[1-6]$/.test(node.tagName)&&node.nextElementSibling&&!node.nextElementSibling.classList.contains('export-page-start')){
            const next=node.nextElementSibling.getBoundingClientRect();
            protect(rect.top,Math.min(next.bottom,next.top+44));
          }
        }
        // Keep the first and last pair of lines together. Do not treat a
        // highlighted code token as a line, or a whole large table as a paragraph.
        const range=document.createRange();
        for(const node of article.querySelectorAll('p,li,pre,th,td,dd,dt')){
          const bounds=node.getBoundingClientRect();
          const item=node.matches('li'),nested=item&&node.querySelector(':scope > :is(ol,ul)');
          if(item&&bounds.height<=limit*.22){
            protect(bounds.top,bounds.bottom);
            continue;
          }
          if(nested)protect(bounds.top,nested.getBoundingClientRect().top+24);
          // One source line may contain many highlighted spans and wrap onto
          // multiple visual rows. Move those rows together when they fit.
          const code=node.matches('pre')&&bounds.height>limit*.42?document.createRange():null;
          if(code)code.setStart(node,0);
          let previousLine,penultimateLine,codeLines=0;
          const finishLine=()=>{
            const rect=code.getBoundingClientRect();
            if(!rect.height)return;
            if(rect.height<limit*.4)protect(rect.top,rect.bottom);
            if(++codeLines===2&&rect.bottom-bounds.top<limit*.3)protect(bounds.top,rect.bottom);
            penultimateLine=previousLine;
            previousLine=rect;
          };
          const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),lines=[];
          let text;
          while(text=walker.nextNode()){
            if(code){
              for(let i=text.data.indexOf('\n');i!==-1;i=text.data.indexOf('\n',i+1)){
                code.setEnd(text,i);
                finishLine();
                code.setStart(text,i+1);
              }
            }
            if(nested&&text.parentElement.closest('li')!==node)continue;
            range.selectNodeContents(text);
            for(const rect of range.getClientRects()){
              if(!rect.height||!rect.width)continue;
              protect(rect.top,rect.bottom);
              if(nested||node.matches('td,th,dd,dt'))continue;
              const last=lines.at(-1);
              if(last&&rect.top<last.bottom-2&&rect.bottom>last.top+2){
                last.top=Math.min(last.top,rect.top);last.bottom=Math.max(last.bottom,rect.bottom);
              }else lines.push({top:rect.top,bottom:rect.bottom});
            }
          }
          if(code){
            code.setEnd(node,node.childNodes.length);finishLine();
            if(penultimateLine&&bounds.bottom-penultimateLine.top<limit*.3)protect(penultimateLine.top,bounds.bottom);
          }
          if(lines.length>=2){
            protect(bounds.top,lines[1].bottom);
            protect(lines.at(-2).top,bounds.bottom);
          }
        }
        const tables=[...article.querySelectorAll('table')].flatMap(table=>{
          const head=table.tHead;if(!head||table.parentElement.closest('table'))return [];
          const header=head.getBoundingClientRect(),rect=table.getBoundingClientRect();
          const first=table.tBodies[0]?.rows[0];
          if(header.height<1||header.height>limit-42)return [];
          if(first){
            const end=first.getBoundingClientRect().bottom;
            protect(header.top,end-header.top<=limit?end:header.bottom+42);
          }
          return [{bottom:rect.bottom,headerFrom:header.top,headerTo:header.bottom}];
        });
        // Walk backwards within this page only. Moving a cut up can only
        // bring earlier ranges into play, even with nested inline formatting.
        protectedRanges.sort((a,b)=>a.top-b.top);
        const starts=[...article.querySelectorAll(':scope > .export-page-start')].map(node=>({
          top:node.getBoundingClientRect().top,previous:node.previousElementSibling?.getBoundingClientRect().bottom??0
        }));
        const pages=[];let from=0,section=0;
        while(from<height){
          // A manual break following a full page must not print the intervening margin.
          while(section<starts.length&&starts[section].previous<=from+.5){
            from=Math.max(from,starts[section++].top);
          }
          if(from>=height)break;
          const table=tables.find(table=>from>=table.headerTo-.5&&from<table.bottom-.5);
          const header=table?table.headerTo-table.headerFrom:0,capacity=limit-header;
          const boundary=Math.min(from+capacity,height,starts[section]?.top??height);let to=boundary;
          let low=0,high=protectedRanges.length;
          while(low<high){const mid=(low+high)>>1;if(protectedRanges[mid].top<boundary)low=mid+1;else high=mid;}
          for(let i=low-1;i>=0;i--){
            const {top,bottom}=protectedRanges[i];
            if(top<=from+.5)break;
            if(bottom-top<=capacity&&top<to-.5&&bottom>to+.5)to=top;
          }
          if(to<=from+.5)to=boundary;
          if(height-to<.5)to=height;
          pages.push({from,to,...(table?{headerFrom:table.headerFrom,headerTo:table.headerTo}:{})});
          from=to;
          if(pages.length>300)return {tooManyPages:true};
        }
        const pageOf=y=>pages.findIndex(page=>y<page.to-.25);
        const outline=headings.map(node=>({title:node.textContent.trim().slice(0,180),level:Number(node.tagName[1]),page:pageOf(node.getBoundingClientRect().top)+1})).filter(h=>h.title&&h.page>0);
        const targets=new Map(),links=[];
        for(const a of article.querySelectorAll('a[href]')){
          let href=a.getAttribute('href');
          if(!/^(https?:|mailto:|#)/i.test(href))continue;
          if(href.startsWith('#')){
            let target;
            try{target=document.getElementById(decodeURIComponent(href.slice(1)));}catch{}
            if(!target)continue;
            const y=target.getBoundingClientRect().top;
            if(!targets.has(target))targets.set(target,{id:'section-'+targets.size,page:pageOf(y),y});
            href='#'+targets.get(target).id;
          }
          for(const rect of a.getClientRects())if(rect.width>0&&rect.height>0)
            links.push({href,page:pageOf((rect.top+rect.bottom)/2),x:rect.left,y:rect.bottom,w:rect.width,h:rect.height});
        }
        const background=getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).slice(0,3).map(Number);
        return {pages,background,title:document.title,outline,targets:[...targets.values()],links,percent};
        """#
        let arguments:[String:Any]=["pageHeight":pageHeight,"pageWidth":pageWidth,"editorWidth":useEditorWidth,
                                    "fit":fitSinglePage,"minimumFit":minimumFit]
        webView.callAsyncJavaScript(script,arguments:arguments,in:nil,in:.page) { [weak self] result in
            guard let self = self, self.completion != nil, self.generation == current else { return }
            switch result {
            case .failure(let error):self.finish(.failure(error))
            case .success(let value):
                if (value as? [String:Any])?["tooManyPages"] as? Bool==true{
                    self.finish(.failure(Self.failure("文稿超过 300 页，请拆分文稿或导出 HTML。")));return
                }
                guard let model=value as? [String:Any],let pages=model["pages"] as? [[String:Double]],!pages.isEmpty,let target=self.output else { self.finish(.failure(Self.failure("PDF 页面信息无效。")));return }
                let background=model["background"] as? [Double] ?? [255,255,255]
                if self.fitSinglePage,let percent=model["percent"] as? Int,(self.minimumFit...100).contains(percent){
                    self.scale *= CGFloat(percent)/100
                }
                guard let consumer=CGDataConsumer(url:target as CFURL) else {self.finish(.failure(Self.failure("无法创建 PDF 文件。")));return}
                var bounds=CGRect(origin:.zero,size:self.paper)
                let info=[kCGPDFContextTitle as String:model["title"] as? String ?? "文稿",kCGPDFContextCreator as String:"Mokune MD"]
                guard let context=CGContext(consumer:consumer,mediaBox:&bounds,info as CFDictionary) else {self.finish(.failure(Self.failure("无法创建 PDF 页面。")));return}
                self.prepareNavigation(model,in:context)
                self.capture(0,pages:pages,background:background,context:context,generation:current)
            }
        }
    }
    private func prepareNavigation(_ model:[String:Any],in context:CGContext){
        let headings=model["outline"] as? [[String:Any]] ?? []
        var cursor=0
        func children(of level:Int)->[[String:Any]]{
            var entries=[[String:Any]]()
            while cursor<headings.count,let next=headings[cursor]["level"] as? Int,next>level {
                let heading=headings[cursor];cursor+=1
                guard let title=heading["title"] as? String,let page=heading["page"] as? Int else{continue}
                var item:[String:Any]=[kCGPDFOutlineTitle as String:title,kCGPDFOutlineDestination as String:page]
                let nested=children(of:next)
                if !nested.isEmpty{item[kCGPDFOutlineChildren as String]=nested}
                entries.append(item)
            }
            return entries
        }
        let tree=children(of:0)
        if !tree.isEmpty{CGPDFContextSetOutline(context,[kCGPDFOutlineChildren as String:tree] as CFDictionary)}
        let links=model["links"] as? [[String:Any]] ?? [],targets=model["targets"] as? [[String:Any]] ?? []
        annotations=Dictionary(grouping:targets+links){$0["page"] as? Int ?? -1}
    }
    private func addLinks(_ index:Int,from:CGFloat,header:CGFloat,in context:CGContext){
        // Drawing a WebKit PDF page copies its content but omits link annotations.
        let body=CGRect(origin:.zero,size:paper).insetBy(dx:margin,dy:margin)
        for item in annotations[index] ?? []{
            guard let y=item["y"] as? Double else{continue}
            let bottom=body.maxY-(header+y-from)*scale
            if let id=item["id"] as? String{
                context.addDestination(id as CFString,at:CGPoint(x:margin,y:min(paper.height,bottom+8)))
                continue
            }
            guard let href=item["href"] as? String,let x=item["x"] as? Double,
                  let w=item["w"] as? Double,let h=item["h"] as? Double else{continue}
            let rect=body.intersection(CGRect(x:margin+x*scale,y:bottom,width:w*scale,height:h*scale))
            guard !rect.isEmpty else{continue}
            if href.hasPrefix("#"){
                context.setDestination(String(href.dropFirst()) as CFString,for:rect)
            }else if let url=URL(string:href),let scheme=url.scheme?.lowercased(),["https","http","mailto"].contains(scheme){
                context.setURL(url as CFURL,for:rect)
            }
        }
    }
    private func capture(_ index:Int,pages:[[String:Double]],background:[Double],context:CGContext,generation current:Int) {
        guard completion != nil,generation == current,let view=webView else {context.closePDF();return}
        if index==pages.count {context.closePDF();finish(.success(()));return}
        guard let from=pages[index]["from"],let to=pages[index]["to"] else {context.closePDF();finish(.failure(Self.failure("PDF 页边界无效。")));return}
        let config=WKPDFConfiguration();config.rect=CGRect(x:0,y:from,width:pageWidth,height:to-from)
        view.createPDF(configuration:config) { [weak self] result in
            guard let self=self, self.generation == current, self.completion != nil else {context.closePDF();return}
            switch result {
            case .failure(let error):context.closePDF();self.finish(.failure(error))
            case .success(let data):
                guard let provider=CGDataProvider(data:data as CFData),let document=CGPDFDocument(provider),let page=document.page(at:1) else {context.closePDF();self.finish(.failure(Self.failure("PDF 页面生成失败。")));return}
                context.beginPDFPage(nil)
                context.setFillColor(CGColor(colorSpace:CGColorSpace(name:CGColorSpace.sRGB)!,components:[background[0]/255,background[1]/255,background[2]/255,1])!);context.fill(CGRect(origin:.zero,size:self.paper))
                let headerFrom=pages[index]["headerFrom"],headerTo=pages[index]["headerTo"],headerHeight=CGFloat((headerTo ?? 0)-(headerFrom ?? 0))
                self.draw(page,in:context,height:CGFloat(to-from),top:headerHeight)
                self.addLinks(index,from:from,header:headerHeight,in:context)
                self.drawRunningMarks(page:index+1,total:pages.count,background:background,in:context)
                if let headerFrom=headerFrom,let headerTo=headerTo {
                    let header=WKPDFConfiguration();header.rect=CGRect(x:0,y:headerFrom,width:self.pageWidth,height:headerTo-headerFrom)
                    view.createPDF(configuration:header){ result in
                        guard self.generation == current, self.completion != nil else {context.closePDF();return}
                        switch result {
                        case .failure(let error):context.closePDF();self.finish(.failure(error))
                        case .success(let data):
                            guard let provider=CGDataProvider(data:data as CFData),let doc=CGPDFDocument(provider),let page=doc.page(at:1) else {context.closePDF();self.finish(.failure(Self.failure("表格表头生成失败。")));return}
                            self.draw(page,in:context,height:headerHeight,top:0);context.endPDFPage();self.capture(index+1,pages:pages,background:background,context:context,generation:current)
                        }
                    }
                } else { context.endPDFPage();self.capture(index+1,pages:pages,background:background,context:context,generation:current) }
            }
        }
    }
    private func drawRunningMarks(page:Int,total:Int,background:[Double],in context:CGContext){
        guard let title=runningTitle else{return}
        let dark=background.count>=3 && background[0]*0.2126+background[1]*0.7152+background[2]*0.0722<130
        let color=NSColor(srgbRed:dark ? 0.82:0.31,green:dark ? 0.85:0.34,blue:dark ? 0.88:0.36,alpha:1)
        let size:CGFloat=8.5
        let attributes:[NSAttributedString.Key:Any]=[.font:NSFont.systemFont(ofSize:size),.foregroundColor:color]
        func line(_ value:String)->CTLine{CTLineCreateWithAttributedString(NSAttributedString(string:value,attributes:attributes))}
        let heading=NSMutableAttributedString(string:title,attributes:attributes)
        if let chinese=NSFont(name:"STXihei",size:size) ?? NSFont(name:"STHeiti",size:size){
            let text=title as NSString
            for i in 0..<text.length where (0x3400...0x9fff).contains(text.character(at:i)){
                heading.addAttribute(.font,value:chinese,range:NSRange(location:i,length:1))
            }
        }
        let titleLine=CTLineCreateWithAttributedString(heading),width=Double(paper.width-2*margin)
        let header=CTLineCreateTruncatedLine(titleLine,width,.end,line("…")) ?? titleLine
        let footer=line("\(page) / \(total)")
        context.saveGState()
        context.textMatrix = .identity
        context.textPosition=CGPoint(x:margin,y:paper.height-margin+(margin-size)/2)
        CTLineDraw(header,context)
        context.textPosition=CGPoint(x:(paper.width-CGFloat(CTLineGetTypographicBounds(footer,nil,nil,nil)))/2,y:(margin-size)/2)
        CTLineDraw(footer,context)
        context.restoreGState()
    }
    private func draw(_ page:CGPDFPage,in context:CGContext,height:CGFloat,top:CGFloat){
        let bounds=page.getBoxRect(.mediaBox)
        context.saveGState();context.translateBy(x:margin,y:paper.height-margin-(height+top)*scale);context.scaleBy(x:scale,y:scale)
        context.clip(to:CGRect(x:0,y:0,width:bounds.width,height:height))
        context.translateBy(x:-bounds.minX,y:-bounds.minY);context.drawPDFPage(page);context.restoreGState()
    }
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error){
        if self.webView === webView{finish(.failure(error))}
    }
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){
        if self.webView === webView{finish(.failure(error))}
    }
    private static func failure(_ message:String)->NSError{NSError(domain:"Mokune.Export",code:1,userInfo:[NSLocalizedDescriptionKey:message])}
    private func finish(_ result:Result<Void,Error>){
        guard let callback=completion else{return};completion=nil;generation += 1
        timeout?.cancel();timeout=nil;webView?.stopLoading();webView?.navigationDelegate=nil
        host?.orderOut(nil);host=nil;webView=nil;output=nil;annotations.removeAll();callback(result)
    }
}
