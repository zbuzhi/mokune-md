import Foundation

enum WorkspaceSearchError:LocalizedError {
    case pattern(String),rules,timeout,limit,replacement
    var errorDescription:String?{switch self{
    case .pattern(let message):return "正则表达式无效：\(message)"
    case .rules:return "文件规则过长；最多 20 条规则，每条不超过 200 字符，用逗号分隔。支持 *、**、?。"
    case .timeout:return "搜索超时，请简化正则表达式或缩小文件范围。"
    case .limit:return "搜索范围超过完整扫描上限，请缩小范围后重试。"
    case .replacement:return "替换内容中的捕获组不存在；可使用 $1…$99、$&（完整匹配）、$$（美元符号）。"
    }}
}
struct WorkspaceSearchPattern {
    let expression:NSRegularExpression,regularExpression:Bool
    init(_ query:String,caseSensitive:Bool=false,wholeWord:Bool=false,regularExpression:Bool=false)throws {
        guard query.utf16.count<=200 else{throw WorkspaceSearchError.pattern("最多输入 200 字符。")}
        self.regularExpression=regularExpression
        var pattern=regularExpression ? query:NSRegularExpression.escapedPattern(for:query)
        if wholeWord{pattern="(?<![\\p{L}\\p{N}\\p{M}_])(?:"+pattern+")(?![\\p{L}\\p{N}\\p{M}_])"}
        do{expression=try NSRegularExpression(pattern:pattern,options:caseSensitive ? []:[.caseInsensitive])}
        catch{throw WorkspaceSearchError.pattern("请检查括号、字符组、量词和反斜杠转义。")}
    }
    func matches(_ text:String,limit:Int,deadline:Date,cancelled:()->Bool,fromUTF16:Int=0)throws->[NSTextCheckingResult] {
        var matches=[NSTextCheckingResult](),timeout=false
        expression.enumerateMatches(in:text,options:[.reportProgress,.withTransparentBounds,.withoutAnchoringBounds],range:NSRange(location:fromUTF16,length:text.utf16.count-fromUTF16)){match,_,stop in
            if cancelled(){stop.pointee=true;return}
            if Date()>deadline{timeout=true;stop.pointee=true;return}
            if let match=match{matches.append(match);if matches.count>=limit{stop.pointee=true}}
        }
        if timeout{throw WorkspaceSearchError.timeout};return matches
    }
    func replacement(_ template:String,match:NSTextCheckingResult,in text:String)throws->String {
        guard regularExpression else{return template}
        var result="",index=template.startIndex
        while index<template.endIndex {
            let char=template[index];index=template.index(after:index)
            guard char=="$",index<template.endIndex else{result.append(char);continue}
            let next=template[index]
            if next=="$"{result.append("$");index=template.index(after:index);continue}
            if next=="&"{result+=(text as NSString).substring(with:match.range);index=template.index(after:index);continue}
            if next.isASCII,next>="0",next<="9" {
                var digits=String(next);index=template.index(after:index)
                if index<template.endIndex,template[index].isASCII,template[index]>="0",template[index]<="9"{digits.append(template[index]);index=template.index(after:index)}
                let group=Int(digits)!
                guard group<match.numberOfRanges else{throw WorkspaceSearchError.replacement}
                let range=match.range(at:group);if range.location != NSNotFound{result+=(text as NSString).substring(with:range)}
            }else{result.append("$")}
        }
        return result
    }
}
struct WorkspaceSearchRules {
    struct Glob {
        enum Token {case literal(Character),one,star,all,directories}
        let tokens:[Token]
        init(_ part:String){
            let anchored=part.hasPrefix("/");var glob=anchored ? String(part.dropFirst()):part
            if glob.hasSuffix("/"){glob+="**"}
            var tokens:[Token]=(!anchored && !glob.contains("/")) ? [.directories]:[],index=glob.startIndex
            while index<glob.endIndex {
                let char=glob[index];index=glob.index(after:index)
                if char=="*" {
                    var count=1;while index<glob.endIndex,glob[index]=="*"{count+=1;index=glob.index(after:index)}
                    if count>1{if index<glob.endIndex,glob[index]=="/"{index=glob.index(after:index);tokens.append(.directories)}else{tokens.append(.all)}}else{tokens.append(.star)}
                }else if char=="?"{tokens.append(.one)}else{for lowered in String(char).lowercased(){tokens.append(.literal(lowered))}}
            };self.tokens=tokens
        }
        // Dynamic programming bounds wildcard matching; repeated stars cannot
        // turn path exclusions into an exponentially backtracking expression.
        func matches(_ path:String)->Bool{
            let text=Array(path.lowercased()),length=text.count;var next=Array(repeating:false,count:length+1);next[length]=true
            for token in tokens.reversed(){var current=Array(repeating:false,count:length+1),slashSuffix=false
                for i in stride(from:length,through:0,by:-1){switch token{
                case .literal(let char):current[i]=i<length && text[i]==char && next[i+1]
                case .one:current[i]=i<length && text[i] != "/" && next[i+1]
                case .star:current[i]=next[i] || (i<length && text[i] != "/" && current[i+1])
                case .all:current[i]=next[i] || (i<length && current[i+1])
                case .directories:if i<length,text[i]=="/",next[i+1]{slashSuffix=true};current[i]=next[i] || slashSuffix
                }};next=current
            };return next[0]
        }
    }
    let include:[Glob],exclude:[Glob],pathFilter:String
    init(pathFilter:String="",include:String="",exclude:String="")throws {
        self.pathFilter=pathFilter.trimmingCharacters(in:.whitespacesAndNewlines)
        func compile(_ value:String)throws->[Glob]{
            guard value.utf16.count<=2000 else{throw WorkspaceSearchError.rules}
            let parts=value.split(whereSeparator:{$0==","||$0=="\n"}).map{$0.trimmingCharacters(in:.whitespacesAndNewlines)}.filter{!$0.isEmpty}
            guard parts.count<=20,parts.allSatisfy({$0.utf16.count<=200}) else{throw WorkspaceSearchError.rules}
            return parts.map{Glob($0)}
        }
        self.include=try compile(include);self.exclude=try compile(exclude)
    }
    private func matches(_ patterns:[Glob],_ path:String)->Bool{patterns.contains{$0.matches(path)}}
    func excludesDirectory(_ path:String)->Bool{matches(exclude,path+"/")}
    func accepts(_ path:String)->Bool{(pathFilter.isEmpty||path.range(of:pathFilter,options:.caseInsensitive) != nil) && (include.isEmpty||matches(include,path)) && !matches(exclude,path)}
}
struct WorkspaceSearchMatch {
    let line:Int,column:Int,rawOffset:Int,normalizedOffset:Int,text:String,match:NSTextCheckingResult
    var range:NSRange{NSRange(location:rawOffset+match.range.location,length:match.range.length)}
    var normalizedRange:NSRange{NSRange(location:normalizedOffset+match.range.location,length:match.range.length)}
    func payload(path:String,name:String,unsaved:Bool)->[String:Any]{
        let source=text as NSString;let range=match.range
        func excerpt(before:Int,matched:Int,after:Int)->(text:String,start:Int,length:Int,clipped:Bool){
            var start=max(0,range.location-before),end=min(source.length,min(NSMaxRange(range),range.location+matched)+after)
            // Do not split a UTF-16 surrogate pair when clipping excerpts.
            if start>0,start<source.length,(0xDC00...0xDFFF).contains(Int(source.character(at:start))){start-=1}
            if end>0,end<source.length,(0xDC00...0xDFFF).contains(Int(source.character(at:end))){end+=1}
            let prefix=start>0 ? "…":"",suffix=end<source.length ? "…":""
            return (prefix+source.substring(with:NSRange(location:start,length:end-start))+suffix,prefix.utf16.count+range.location-start,min(range.length,end-range.location),start>0||end<source.length)
        }
        let snippet=excerpt(before:48,matched:160,after:80)
        var payload:[String:Any]=["path":path,"name":name,"line":line,"column":column,"length":range.length,"snippet":snippet.text,"matchStart":snippet.start,"matchLength":snippet.length,"unsaved":unsaved]
        if snippet.clipped {
            payload["context"]=excerpt(before:400,matched:600,after:400).text
        }
        return payload
    }
}
extension WorkspaceSearchPattern {
    func documentMatches(_ raw:String,limit:Int,deadline:Date,cancelled:()->Bool={false})throws->[WorkspaceSearchMatch]{
        let source=raw as NSString;var cursor=raw.hasPrefix("\u{feff}") ? 1:0,normalized=0,line=1,items=[WorkspaceSearchMatch]()
        let newlines=CharacterSet(charactersIn:"\r\n")
        while cursor<=source.length {
            if cancelled(){break};if Date()>deadline{throw WorkspaceSearchError.timeout}
            let newline=source.rangeOfCharacter(from:newlines,range:NSRange(location:cursor,length:source.length-cursor)),end=newline.location==NSNotFound ? source.length:newline.location
            let text=source.substring(with:NSRange(location:cursor,length:end-cursor))
            for match in try matches(text,limit:max(1,limit-items.count),deadline:deadline,cancelled:cancelled){items.append(WorkspaceSearchMatch(line:line,column:match.range.location+1,rawOffset:cursor,normalizedOffset:normalized,text:text,match:match))}
            if items.count>=limit||end==source.length{break}
            var eol=1;if source.character(at:end)==13,end+1<source.length,source.character(at:end+1)==10{eol=2}
            cursor=end+eol;normalized+=text.utf16.count+1;line+=1
        }
        return items
    }
}
