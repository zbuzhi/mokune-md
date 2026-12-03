import AppKit

// This service uses AppKit's background request APIs. Shared spell-checker state
// is only accessed on the main thread, and the user's dictionaries/preferences
// are never changed. Each request owns and closes its temporary document tag.
final class LocalSpellingChecker {
    struct Word {let word:String,range:NSRange}
    struct Prepared {let words:[Word],text:String,truncated:Bool}
    static func prepare(_ input:[String])->Prepared {
        let expression=try! NSRegularExpression(pattern:"^[\\p{Latin}][\\p{Latin}\\p{M}]*(?:['’][\\p{Latin}][\\p{Latin}\\p{M}]*)*$")
        var seen=Set<String>(),words=[Word](),text="the ",truncated=false
        for word in input {
            let length=word.utf16.count
            guard length>=2,length<=64,expression.firstMatch(in:word,range:NSRange(location:0,length:length))?.range==NSRange(location:0,length:length) else{continue}
            if !seen.insert(word).inserted{continue}
            guard words.count<300,text.utf16.count+length+1<=20000 else{truncated=true;break}
            if !words.isEmpty{text+=" "};let start=text.utf16.count;text+=word;words.append(Word(word:word,range:NSRange(location:start,length:length)))
        }
        return Prepared(words:words,text:text+".",truncated:truncated)
    }
    static func languages(_ checker:NSSpellChecker)->[String]{checker.availableLanguages.filter{$0 != "Multilingual"}}
    static func language(_ requested:String,available:[String])->String? {
        let normalized=requested.replacingOccurrences(of:"-",with:"_").lowercased()
        if let exact=available.first(where:{$0.replacingOccurrences(of:"-",with:"_").lowercased()==normalized}){return exact}
        if normalized=="en_us"{return available.first{$0=="en"} ?? available.first{$0.hasPrefix("en_")}}
        return nil
    }
    static func check(words input:[String],language requested:String="en_US",completion:@escaping ([String:Any])->Void){
        precondition(Thread.isMainThread)
        let checker=NSSpellChecker.shared,available=languages(checker)
        guard let language=language(requested,available:available) else{completion(["error":"所选拼写词典不可用，请选择已安装的语言。","languages":available]);return}
        let prepared=prepare(input)
        guard !prepared.words.isEmpty else{completion(["items":[],"language":language,"languages":available,"truncated":prepared.truncated]);return}
        let tag=NSSpellChecker.uniqueSpellDocumentTag(),orthography=NSOrthography.defaultOrthography(forLanguage:language)
        var completed=false,timeout:DispatchWorkItem?
        func complete(_ value:[String:Any]){
            guard !completed else{return};completed=true
            let pending=timeout;timeout=nil;pending?.cancel();checker.closeSpellDocument(withTag:tag);completion(value)
        }
        let deadline=DispatchWorkItem{complete(["error":"系统拼写检查暂时未响应，请稍后重试。"])}
        timeout=deadline;DispatchQueue.main.asyncAfter(deadline:.now()+12,execute:deadline)
        checker.requestChecking(of:prepared.text,range:NSRange(location:0,length:prepared.text.utf16.count),types:NSTextCheckingResult.CheckingType.spelling.rawValue,options:[.orthography:orthography],inSpellDocumentWithTag:tag){_,results,_,_ in
            DispatchQueue.main.async {
                guard !completed else{return}
                let wrong=prepared.words.filter{word in results.contains{result in result.resultType.contains(.spelling)&&NSIntersectionRange(word.range,result.range).length>0}}
                guard !wrong.isEmpty else{complete(["items":[],"language":language,"languages":available,"truncated":prepared.truncated]);return}
                var items=wrong.map{["word":$0.word,"suggestions":[String](),"suggestionsPending":true] as [String:Any]}
                let suggestionCount=min(24,wrong.count);var next=0,finished=0
                func finish(){complete(["items":items,"language":language,"languages":available,"truncated":prepared.truncated])}
                // Limit outstanding requests and only generate menus for the first
                // 24 errors. A single-word request can fetch any deferred menu.
                func start(){
                    guard !completed,next<suggestionCount else{return};let index=next;next+=1
                    let word=wrong[index].word,text="A "+word,range=NSRange(location:2,length:word.utf16.count)
                    checker.requestCandidates(forSelectedRange:range,in:text,types:NSTextCheckingResult.CheckingType.spelling.rawValue|NSTextCheckingResult.CheckingType.correction.rawValue,options:[.orthography:orthography],inSpellDocumentWithTag:tag){_,candidates in
                        DispatchQueue.main.async {
                            guard !completed else{return}
                            var seen=Set<String>(),suggestions=[String]()
                            for candidate in candidates {
                                guard let raw=candidate.replacementString else{continue}
                                var value=raw.trimmingCharacters(in:.whitespacesAndNewlines)
                                if word==word.lowercased(){value=value.lowercased()}
                                guard !value.isEmpty,value.utf16.count<=80,value.caseInsensitiveCompare(word) != .orderedSame,!value.contains(where:{$0=="\n"||$0=="\r"||$0=="\0"}),seen.insert(value).inserted else{continue}
                                suggestions.append(value);if suggestions.count>=5{break}
                            }
                            items[index]=["word":word,"suggestions":suggestions];finished+=1
                            if finished==suggestionCount{finish()}else{start()}
                        }
                    }
                }
                for _ in 0..<min(4,suggestionCount){start()}
            }
        }
    }
}

extension AppDelegate {
    func spellcheck(_ body:[String:Any]){
        guard let id=body["id"] as? String else{return}
        guard !inputComposing else{send(["type":"spellingResult","id":id,"error":"请完成当前输入，再检查拼写。"]);return}
        guard let words=body["words"] as? [String],words.count<=1000 else{send(["type":"spellingResult","id":id,"error":"拼写检查词条无效或过多，请缩小范围后重试。"]);return}
        let language=body["language"] as? String ?? "en_US"
        LocalSpellingChecker.check(words:words,language:language){[weak self] value in
            var payload=value;payload["type"]="spellingResult";payload["id"]=id;self?.send(payload)
        }
    }
}
