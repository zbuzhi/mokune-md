import Foundation
import Darwin

// Owned by the serial search queue. Metadata is reused between queries; decoded
// content has an LRU budget, so library size does not determine memory use.
final class WorkspaceSearchLibrary {
    struct Entry {let path:String,name:String}
    final class Cached {
        let stamp:String,text:String,cost:Int
        var previous:String?,next:String?
        init(stamp:String,text:String,cost:Int){self.stamp=stamp;self.text=text;self.cost=cost}
    }
    private(set) var files:[Entry]?
    private(set) var indexIncomplete=false
    private var cache=[String:Cached](),head:String?,tail:String?,cost=0
    private(set) var cacheHits=0,diskReads=0,indexBuilds=0
    let directory:WorkspaceDirectory,cacheBudget:Int,maxFileBytes:Int
    init(directory:WorkspaceDirectory,cacheBudget:Int=64*1024*1024,maxFileBytes:Int=20*1024*1024){self.directory=directory;self.cacheBudget=cacheBudget;self.maxFileBytes=maxFileBytes}
    func invalidate(){files=nil;indexIncomplete=false}
    // File events usually change one entry. Directory changes or lost events
    // fall back to a full enumeration; unchanged decoded content stays reusable.
    func refresh(paths:[String]?) {
        guard let paths=paths,let files=files,!indexIncomplete else{invalidate();return}
        let known=Set(files.map{$0.path});var removed=Set<String>(),added=[Entry]()
        for path in Set(paths){
            guard !path.isEmpty,!path.hasPrefix("/"),!path.split(separator:"/").contains("..") else{invalidate();return}
            let visible = !path.split(separator:"/").contains{$0.hasPrefix(".")||$0=="node_modules"}
            let url=directory.root.appendingPathComponent(path)
            if let values=try? url.resourceValues(forKeys:[.isDirectoryKey,.isRegularFileKey,.isSymbolicLinkKey,.isPackageKey]){
                if values.isDirectory==true,values.isSymbolicLink != true,values.isPackage != true,visible{invalidate();return}
                if visible,values.isRegularFile==true,values.isSymbolicLink != true,WorkspaceDirectory.extensions.contains(url.pathExtension.lowercased()),(try? directory.resolve(path))==url.standardizedFileURL{
                    if !known.contains(path){added.append(Entry(path:path,name:url.lastPathComponent))};continue
                }
            }
            if known.contains(path){removed.insert(path)}
            let prefix=path+"/";var low=0,high=files.count
            while low<high{let middle=(low+high)/2;if files[middle].path<prefix{low=middle+1}else{high=middle}}
            while low<files.count,files[low].path.hasPrefix(prefix){removed.insert(files[low].path);low+=1}
        }
        guard !removed.isEmpty || !added.isEmpty else{return}
        let updated=files.filter{!removed.contains($0.path)}+added
        if updated.count>200000{invalidate();return}
        self.files=updated.sorted{$0.path<$1.path}
        for path in removed{remove(path)}
    }
    private func remove(_ path:String){
        guard let value=cache.removeValue(forKey:path) else{return};cost-=value.cost
        if let previous=value.previous{cache[previous]?.next=value.next}else{head=value.next}
        if let next=value.next{cache[next]?.previous=value.previous}else{tail=value.previous}
    }
    private func insert(_ path:String,_ value:Cached){
        value.previous=nil;value.next=head;cache[head ?? ""]?.previous=path
        if tail==nil{tail=path};head=path;cache[path]=value;cost+=value.cost
    }
    func index(cancelled:()->Bool,progress:(Int)->Void)->[Entry]? {
        if let files=files{return files}
        let keys:Set<URLResourceKey>=[.isDirectoryKey,.isRegularFileKey,.isSymbolicLinkKey,.isPackageKey]
        var entries=[Entry](),incomplete=false,visited=0
        guard let walker=FileManager.default.enumerator(at:directory.root,includingPropertiesForKeys:Array(keys),options:[.skipsHiddenFiles,.skipsPackageDescendants],errorHandler:{_,_ in incomplete=true;return true}) else {indexIncomplete=true;files=[];return []}
        for case let url as URL in walker {
            if cancelled(){return nil}
            visited+=1
            guard let values=try? url.resourceValues(forKeys:keys) else{incomplete=true;continue}
            if values.isSymbolicLink==true||values.isPackage==true||url.lastPathComponent=="node_modules"{walker.skipDescendants();continue}
            if values.isRegularFile==true,WorkspaceDirectory.extensions.contains(url.pathExtension.lowercased()),let path=directory.relative(url){entries.append(Entry(path:path,name:url.lastPathComponent))}
            if visited%128==0{progress(entries.count)}
            if entries.count>=200000||visited>=1000000{incomplete=true;break}
        }
        entries.sort{$0.path<$1.path};indexBuilds+=1;files=entries;indexIncomplete=incomplete;progress(entries.count);return entries
    }
    func text(_ entry:Entry,cancelled:()->Bool)throws->String? {
        if cancelled(){return nil}
        let url=try directory.resolve(entry.path)
        func stamp()throws->String{
            var value=stat()
            guard lstat(url.path,&value)==0 else{throw CocoaError(.fileReadUnknown)}
            guard value.st_mode & S_IFMT == S_IFREG,value.st_size<=maxFileBytes else{throw WorkspaceSearchError.limit}
            return "\(value.st_dev):\(value.st_ino):\(value.st_size):\(value.st_mtimespec.tv_sec):\(value.st_mtimespec.tv_nsec):\(value.st_ctimespec.tv_sec):\(value.st_ctimespec.tv_nsec)"
        }
        let before=try stamp()
        if let cached=cache[entry.path],cached.stamp==before{remove(entry.path);insert(entry.path,cached);cacheHits+=1;return cached.text}
        remove(entry.path)
        let handle=try FileHandle(forReadingFrom:url);defer{try? handle.close()}
        var data=Data()
        while true {
            if cancelled(){return nil}
            let chunk=try handle.read(upToCount:256*1024) ?? Data();if chunk.isEmpty{break}
            guard data.count+chunk.count<=maxFileBytes else{throw WorkspaceSearchError.limit};data.append(chunk)
        }
        guard before == (try stamp()),!data.contains(0),String(data:data,encoding:.utf8) != nil else{throw CocoaError(.fileReadCorruptFile)}
        let text=String(decoding:data,as:UTF8.self)
        diskReads+=1
        let size=text.utf16.count*2
        if size<=cacheBudget {
            while cost+size>cacheBudget,let oldest=tail{remove(oldest)}
            insert(entry.path,Cached(stamp:before,text:text,cost:size))
        }
        return text
    }
}

// A cursor retains only the current document and a 200-result page. Continuing
// inside a line keeps regex anchors/lookbehind relative to the original line.
final class WorkspaceSearchPageSession {
    let id=UUID().uuidString,pattern:WorkspaceSearchPattern,rules:WorkspaceSearchRules,overrides:[String:String]
    private var files:[WorkspaceSearchLibrary.Entry]?,fileIndex=0,source:NSString?,line=1,lineStart=0,normalized=0,matchOffset=0
    private(set) var skipped=0,found=0
    init(pattern:WorkspaceSearchPattern,rules:WorkspaceSearchRules,overrides:[String:String]){self.pattern=pattern;self.rules=rules;self.overrides=overrides}
    func page(library:WorkspaceSearchLibrary,limit:Int=200,cancelled:()->Bool,progress:(String,Int,Int)->Void)->[String:Any] {
        var items=[[String:Any]](),warning:String?
        if files==nil {
            if let indexed=library.index(cancelled:cancelled,progress:{progress("indexing",$0,0)}){
                var filtered=[WorkspaceSearchLibrary.Entry](),interrupted=false
                for (index,entry) in indexed.enumerated(){
                    if cancelled(){interrupted=true;break}
                    if rules.accepts(entry.path){filtered.append(entry)}
                    if index%128==0{progress("filtering",index,indexed.count)}
                }
                if !interrupted{files=filtered}
            }
        }
        if let files=files {
            while fileIndex<files.count && items.count<limit && !cancelled() {
                let entry=files[fileIndex]
                if source==nil {
                    do {
                        guard let text=try overrides[entry.path] ?? library.text(entry,cancelled:cancelled) else{break}
                        guard text.utf8.count<=library.maxFileBytes else{throw WorkspaceSearchError.limit}
                        source=text as NSString;line=1;lineStart=text.hasPrefix("\u{feff}") ? 1:0;normalized=0;matchOffset=0
                    }catch{skipped+=1;fileIndex+=1;progress("searching",fileIndex,files.count);continue}
                }
                guard let source=source else{break}
                var completed=false
                while lineStart<=source.length && items.count<limit && !cancelled() {
                    let newline=source.rangeOfCharacter(from:CharacterSet(charactersIn:"\r\n"),range:NSRange(location:lineStart,length:source.length-lineStart))
                    let end=newline.location==NSNotFound ? source.length:newline.location
                    let text=source.substring(with:NSRange(location:lineStart,length:end-lineStart)),length=end-lineStart
                    do {
                        if matchOffset<=length {
                            let matches=try pattern.matches(text,limit:limit-items.count,deadline:Date().addingTimeInterval(2),cancelled:cancelled,fromUTF16:matchOffset)
                            for match in matches {
                                let item=WorkspaceSearchMatch(line:line,column:match.range.location+1,rawOffset:lineStart,normalizedOffset:normalized,text:text,match:match)
                                items.append(item.payload(path:entry.path,name:entry.name,unsaved:overrides[entry.path] != nil));found+=1
                                matchOffset=NSMaxRange(match.range)
                                if match.range.length==0 {
                                    matchOffset+=1
                                    if matchOffset<length,(0xDC00...0xDFFF).contains(Int((text as NSString).character(at:matchOffset))){matchOffset+=1}
                                }
                            }
                            if items.count>=limit||cancelled(){break}
                        }
                    }catch{warning=error.localizedDescription;skipped+=1;completed=true;break}
                    if end==source.length{completed=true;break}
                    var eol=1;if source.character(at:end)==13,end+1<source.length,source.character(at:end+1)==10{eol=2}
                    lineStart=end+eol;normalized+=length+1;line+=1;matchOffset=0
                }
                if completed{self.source=nil;fileIndex+=1}
                progress("searching",fileIndex,files.count)
            }
        }
        var result:[String:Any]=["sessionID":id,"items":items,"hasMore":files==nil||fileIndex<(files?.count ?? 0),"stopped":cancelled(),"scanned":fileIndex,"total":files?.count ?? 0,"found":found,"skipped":skipped,"truncated":library.indexIncomplete||skipped>0,"cacheHits":library.cacheHits,"diskReads":library.diskReads,"indexBuilds":library.indexBuilds]
        if let warning=warning{result["warning"]=warning};return result
    }
}
