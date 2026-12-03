import Foundation
struct WorkspaceSearch {
    struct Result {var items=[[String:Any]](),truncated=false,error:String?}
    static func find(_ query:String,in directory:WorkspaceDirectory,files:[[String:String]],caseSensitive:Bool=false,wholeWord:Bool=false,pathFilter:String="",regularExpression:Bool=false,include:String="",exclude:String="",overrides:[String:String]=[:],cancelled:()->Bool={false})->Result{
        guard !query.isEmpty else{return Result()}
        var result=Result(),budget=20*1024*1024
        do {
            let pattern=try WorkspaceSearchPattern(query,caseSensitive:caseSensitive,wholeWord:wholeWord,regularExpression:regularExpression)
            let rules=try WorkspaceSearchRules(pathFilter:pathFilter,include:include,exclude:exclude),deadline=Date().addingTimeInterval(2)
            for entry in files {
                if cancelled(){break}
                guard let path=entry["path"],rules.accepts(path),let url=try? directory.resolve(path) else{continue}
                let raw:String,size:Int
                if let text=overrides[path]{raw=text;size=text.utf8.count}
                else {
                    guard let bytes=try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize else{result.truncated=true;continue}
                    guard bytes<=2*1024*1024 else{result.truncated=true;continue}
                    guard bytes<=budget else{result.truncated=true;break}
                    guard let data=try? Data(contentsOf:url),String(data:data,encoding:.utf8) != nil,!data.contains(0) else{result.truncated=true;continue}
                    raw=String(decoding:data,as:UTF8.self);size=data.count
                }
                guard size<=2*1024*1024 else{result.truncated=true;continue}
                guard size<=budget else{result.truncated=true;break};budget-=size
                let matches=try pattern.documentMatches(raw,limit:200-result.items.count,deadline:deadline,cancelled:cancelled)
                result.items+=matches.map{$0.payload(path:path,name:entry["name"] ?? url.lastPathComponent,unsaved:overrides[path] != nil)}
                if result.items.count>=200{result.truncated=true;break}
            }
        }catch{result.error=error.localizedDescription}
        return result
    }
}
