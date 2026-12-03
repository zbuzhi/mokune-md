import Foundation

struct WorkspaceReplacementIssue {
    let path:String,reason:String
    var line=1,column=1,canOpen=true
    var payload:[String:Any] { ["path":path,"reason":reason,"line":line,"column":column,"canOpen":canOpen] }
}

enum WorkspaceReplacementError:LocalizedError {
    case stale,changes([WorkspaceReplacementIssue]),blocked(WorkspaceReplacementIssue),empty,unreadable(String)
    case writeFailed(String,[WorkspaceReplacementIssue],rollbackIncomplete:Bool)
    var issues:[WorkspaceReplacementIssue] {
        switch self {
        case .changes(let issues),.writeFailed(_,let issues,_):return issues
        case .blocked(let issue):return [issue]
        case .unreadable(let path):return [.init(path:path,reason:"读取失败")]
        default:return []
        }
    }
    var errorDescription:String?{switch self{
    case .stale,.changes:return "文稿、磁盘或文件范围在预览后发生变化，请重新预览；没有覆盖新内容。"
    case .blocked(let issue):return "\(issue.reason)，请检查文稿后重新预览。"
    case .empty:return "请选择至少一个有实际修改的文件。"
    case .writeFailed(let cause,_,let incomplete):
        return incomplete ? "批量写入失败，部分文件需要检查；替换前版本已保留。\(cause)" :
            "批量写入失败，本次已完成的写入已回退。\(cause)"
    case .unreadable(let path):return "无法完整读取文稿 \(path)，请检查权限或编码后重新预览。"
    }}
}
struct WorkspaceReplacement {
    struct OpenFile {let id:String,revision:Int,raw:String,baseline:Data?,readOnly:Bool}
    struct Change {let from:Int,to:Int,insert:String;var payload:[String:Any]{["from":from,"to":to,"insert":insert]}}
    struct File {
        let path:String,url:URL,disk:Data,before:String,after:String,tabID:String?,revision:Int?,count:Int,changes:[Change],line:Int,column:Int
        func issue(_ reason:String,canOpen:Bool=true)->WorkspaceReplacementIssue {
            .init(path:path,reason:reason,line:line,column:column,canOpen:canOpen)
        }
        var payload:[String:Any]{["path":path,"count":count,"unsaved":Data(before.utf8) != disk,"open":tabID != nil]}
    }
    let id:String,token:String,root:URL,files:[File],paths:Set<String>,rules:WorkspaceSearchRules
    static func prepare(query:String,replacement:String,token:String,directory:WorkspaceDirectory,opened:[String:OpenFile],caseSensitive:Bool=false,wholeWord:Bool=false,regularExpression:Bool=false,pathFilter:String="",include:String="",exclude:String="",cancelled:()->Bool={false})throws->Self {
        guard !query.isEmpty,replacement.utf16.count<=10000 else{throw WorkspaceSearchError.limit}
        let pattern=try WorkspaceSearchPattern(query,caseSensitive:caseSensitive,wholeWord:wholeWord,regularExpression:regularExpression),rules=try WorkspaceSearchRules(pathFilter:pathFilter,include:include,exclude:exclude)
        let index=WorkspaceIndex.files(in:directory,excluding:rules.excludesDirectory,including:rules.accepts)
        guard !index.truncated else{throw WorkspaceSearchError.limit}
        let deadline=Date().addingTimeInterval(5);var budget=20*1024*1024,outputBudget=40*1024*1024,total=0,files=[File]()
        for item in index.items {
            if cancelled(){throw WorkspaceReplacementError.stale}
            guard let path=item["path"] else{continue}
            guard let url=try? directory.resolve(path) else{
                throw WorkspaceReplacementError.changes([.init(path:path,reason:"原路径已不可用",canOpen:false)])
            }
            guard let size=try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize else{throw WorkspaceReplacementError.unreadable(path)}
            guard size<=2*1024*1024,size<=budget else{throw WorkspaceSearchError.limit}
            let disk:Data,diskRaw:String
            do{disk=try Data(contentsOf:url);diskRaw=try FileStore.decode(disk)}catch{throw WorkspaceReplacementError.unreadable(path)}
            let open=opened[url.path],raw=open?.raw ?? diskRaw
            budget-=max(disk.count,raw.utf8.count);guard budget>=0,disk.count<=2*1024*1024 else{throw WorkspaceSearchError.limit}
            guard raw.utf8.count<=2*1024*1024 else{throw WorkspaceSearchError.limit}
            let matches=try pattern.documentMatches(raw,limit:10001-total,deadline:deadline,cancelled:cancelled);total+=matches.count
            guard total<=10000 else{throw WorkspaceSearchError.limit}
            if matches.isEmpty{continue}
            if let open,open.baseline != disk || open.readOnly,let match=matches.first {
                let issue=WorkspaceReplacementIssue(path:path,reason:open.readOnly ? "文稿处于阅读模式" : "磁盘版本已变化",line:match.line,column:match.column)
                throw WorkspaceReplacementError.blocked(issue)
            }
            let newlines=try NSRegularExpression(pattern:"\\r\\n|\\r|\\n"),rawSource=raw as NSString
            var frequencies=[String:Int]()
            let eols=newlines.matches(in:raw,range:NSRange(location:0,length:rawSource.length)).map{rawSource.substring(with:$0.range)}
            for eol in eols{frequencies[eol,default:0]+=1}
            let preferred=eols.first{frequencies[$0]==frequencies.values.max()} ?? "\n"
            var rawChanges=[(NSRange,String)](),changes=[Change]()
            var firstChanged:WorkspaceSearchMatch?
            for item in matches {
                let inserted=try pattern.replacement(replacement,match:item.match,in:item.text)
                let normalized=inserted.replacingOccurrences(of:"\r\n",with:"\n").replacingOccurrences(of:"\r",with:"\n")
                let original=(raw as NSString).substring(with:item.range),encoded=normalized.replacingOccurrences(of:"\n",with:preferred)
                if original==encoded{continue}
                if firstChanged==nil{firstChanged=item}
                changes.append(Change(from:item.normalizedRange.location,to:NSMaxRange(item.normalizedRange),insert:normalized));rawChanges.append((item.range,encoded))
            }
            guard let firstChanged else{continue}
            let estimated=raw.utf8.count+rawChanges.reduce(0){$0+$1.1.utf8.count}
            guard estimated<=20*1024*1024,estimated<=outputBudget else{throw WorkspaceSearchError.limit}
            let after=NSMutableString(string:raw)
            for (range,insert) in rawChanges.reversed(){after.replaceCharacters(in:range,with:insert)}
            let text=String(after);_ = try FileStore.decode(Data(text.utf8));outputBudget-=text.utf8.count
            files.append(File(path:path,url:url,disk:disk,before:raw,after:text,tabID:open?.id,revision:open?.revision,count:changes.count,changes:changes,line:firstChanged.line,column:firstChanged.column))
            guard files.count<=200 else{throw WorkspaceSearchError.limit}
        }
        return Self(id:UUID().uuidString,token:token,root:directory.root,files:files,paths:Set(index.items.compactMap{$0["path"]}),rules:rules)
    }
    func selected(_ paths:[String])throws->[File]{let wanted=Set(paths);guard !wanted.isEmpty,wanted.count==paths.count,wanted.isSubset(of:Set(files.map{$0.path})) else{throw WorkspaceReplacementError.empty};return files.filter{wanted.contains($0.path)}}
    func validate(_ selected:[File],directory:WorkspaceDirectory,opened:[String:OpenFile])throws {
        guard root==directory.root else{throw WorkspaceReplacementError.stale}
        let index=WorkspaceIndex.files(in:directory,excluding:rules.excludesDirectory,including:rules.accepts)
        guard !index.truncated else{throw WorkspaceReplacementError.stale}
        let currentPaths=Set(index.items.compactMap{$0["path"]})
        var issues=[WorkspaceReplacementIssue]()
        for file in selected {
            guard (try? directory.resolve(file.path))==file.url else{
                issues.append(file.issue("原路径已不可用",canOpen:false));continue
            }
            guard (try? Data(contentsOf:file.url))==file.disk else{
                issues.append(file.issue("磁盘内容已变化或无法读取"));continue
            }
            let open=opened[file.url.path]
            if let open,open.readOnly { issues.append(file.issue("文稿处于阅读模式")) }
            else if let id=file.tabID {
                if open?.id != id || open?.revision != file.revision || open.map({Data($0.raw.utf8)}) != Data(file.before.utf8) || open?.baseline != file.disk {
                    issues.append(file.issue("打开状态或未保存编辑已变化"))
                }
            }else if open != nil { issues.append(file.issue("文稿已打开")) }
        }
        let identified=Set(issues.map{$0.path})
        for path in currentPaths.symmetricDifference(paths).subtracting(identified).sorted() {
            let exists=currentPaths.contains(path)
            issues.append(.init(path:path,reason:exists ? "新进入替换范围" : "已移出替换范围",canOpen:exists))
        }
        if !issues.isEmpty { throw WorkspaceReplacementError.changes(issues) }
    }
    struct Write {
        let path:String,url:URL,before:Data,after:Data
        var line=1,column=1
        func issue(_ reason:String,canOpen:Bool=true)->WorkspaceReplacementIssue {
            .init(path:path,reason:reason,line:line,column:column,canOpen:canOpen)
        }
    }
    static func write(_ files:[Write],directory:WorkspaceDirectory,writer:(Data,URL,Data?)throws->Void={try FileStore.atomicWrite($0,to:$1,baseline:$2)})throws {
        func accessible(_ file:Write)->Bool{(try? directory.resolve(file.path))==file.url}
        func valid(_ file:Write,_ bytes:Data)->Bool{accessible(file) && (try? Data(contentsOf:file.url))==bytes}
        let stale=files.filter{!valid($0,$0.before)}.map{$0.issue("写入前磁盘内容已变化",canOpen:accessible($0))}
        guard stale.isEmpty else{throw WorkspaceReplacementError.changes(stale)}
        var written=[Write]()
        for file in files {
            do {
                guard valid(file,file.before) else{throw FileStoreError.conflict}
                try writer(file.after,file.url,file.before)
                written.append(file)
            } catch {
                let cause=error is FileStoreError ? "写入前检测到文件变化。" : error.localizedDescription
                var issues=[file.issue("写入未完成",canOpen:accessible(file))]
                var incomplete=false
                for prior in written.reversed() {
                    do {
                        guard valid(prior,prior.after) else{throw FileStoreError.conflict}
                        try writer(prior.before,prior.url,prior.after)
                    } catch {
                        incomplete=true
                        issues.append(prior.issue("未能安全回退，请检查文件和版本历史",canOpen:accessible(prior)))
                    }
                }
                if !valid(file,file.before) {
                    incomplete=true
                    issues[0]=file.issue("写入未完成，文件内容已变化或无法核验",canOpen:accessible(file))
                }
                throw WorkspaceReplacementError.writeFailed(cause,issues,rollbackIncomplete:incomplete)
            }
        }
    }

}
struct WorkspaceReplacementUndo {
    let root:URL,files:[WorkspaceReplacement.File]
    func writes(directory:WorkspaceDirectory,opened:[String:WorkspaceReplacement.OpenFile])throws->[WorkspaceReplacement.Write]{
        guard root==directory.root else{throw WorkspaceReplacementError.stale}
        var writes=[WorkspaceReplacement.Write](),issues=[WorkspaceReplacementIssue]()
        for file in files {
            guard (try? directory.resolve(file.path))==file.url else{issues.append(file.issue("原路径已不可用",canOpen:false));continue}
            guard let disk=try? Data(contentsOf:file.url) else{issues.append(file.issue("磁盘内容无法读取"));continue}
            let after=Data(file.after.utf8)
            let open=opened[file.url.path]
            if let id=file.tabID {
                guard let open,open.id==id,Data(open.raw.utf8)==after,!open.readOnly,open.baseline==disk,(disk==file.disk||disk==after) else{
                    issues.append(file.issue("打开状态、未保存编辑或磁盘内容已变化"));continue
                }
            }else{
                guard disk==after,open.map({Data($0.raw.utf8)==after && $0.baseline==disk && !$0.readOnly}) ?? true else{
                    issues.append(file.issue("替换后的内容已变化或文稿处于阅读模式"));continue
                }
            }
            if disk != file.disk{writes.append(.init(path:file.path,url:file.url,before:disk,after:file.disk,line:file.line,column:file.column))}
        }
        if !issues.isEmpty{throw WorkspaceReplacementError.changes(issues)}
        return writes
    }
}
