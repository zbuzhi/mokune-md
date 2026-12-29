import AppKit
// Lightweight bridge fixture; dictionary behavior is tested without launching or
// editing a user document and without learning or unlearning any system word.
final class AppDelegate {var inputComposing=false;var sent=[[String:Any]]();func send(_ payload:[String:Any]){sent.append(payload)}}
func check(_ value:Bool,_ message:String){if !value{fputs("FAIL: \(message)\n",stderr);exit(1)};print("PASS: \(message)")}
let prepared=LocalSpellingChecker.prepare(["hello","hello","中文","a","x/y","speling",String(repeating:"a",count:65),"can't","naïve"])
check(prepared.words.map{$0.word}==["hello","speling","can't","naïve"],"word limits, deduplication and Latin-only sanitization")
check(prepared.words[1].range.location==10&&prepared.text=="the hello speling can't naïve.","UTF-16 offsets remain stable in the bounded request")
let letters=Array("abcdefghijklmnopqrstuvwxyz")
let many=(0..<350).map{index in
    let first=letters[index / letters.count]
    let second=letters[index % letters.count]
    return "zzzzspeling\(first)\(second)"
}
let bounded=LocalSpellingChecker.prepare(many)
check(bounded.words.count==300&&bounded.truncated,"large requests stop at 300 unique words with an explicit bound")
check(LocalSpellingChecker.language("en_US",available:["en","en_GB"])=="en"&&LocalSpellingChecker.language("bogus",available:["en"])==nil,"English default maps to the installed dictionary and invalid languages are explicit")
let app=NSApplication.shared;app.setActivationPolicy(.accessory)
var finished=false
LocalSpellingChecker.check(words:["hello","speling","中国","world","can't"],language:"en_US"){result in
 guard let items=result["items"] as? [[String:Any]] else{fputs("FAIL: \(result)\n",stderr);exit(1)}
 check(items.contains{$0["word"] as? String=="speling"},"system dictionary identifies an English misspelling")
 check(!items.contains{$0["word"] as? String=="hello"||$0["word"] as? String=="world"},"correct English words remain unmarked")
 let suggestions=items.first{$0["word"] as? String=="speling"}?["suggestions"] as? [String] ?? []
 check(suggestions.contains("spelling")&&suggestions.count<=5,"background candidate API returns bounded useful corrections")
 check(Thread.isMainThread,"completion returns to the main thread for the web bridge")
 finished=true
}
let deadline=Date().addingTimeInterval(20)
while !finished&&Date()<deadline{RunLoop.current.run(until:Date().addingTimeInterval(0.05))}
check(finished,"background spell request completes")
var empty:[String:Any]?;LocalSpellingChecker.check(words:[],language:"en_US"){empty=$0}
check((empty?["items"] as? [[String:Any]])?.isEmpty==true,"empty scans return promptly without checking text")
var unsupported:[String:Any]?;LocalSpellingChecker.check(words:["speling"],language:"not-installed"){unsupported=$0}
check(unsupported?["error"] as? String != nil,"unavailable dictionaries produce an explicit error")
let bridge=AppDelegate();bridge.inputComposing=true;bridge.spellcheck(["id":"ime","words":["speling"]])
check(bridge.sent.first?["error"] as? String != nil&&bridge.sent.first?["id"] as? String=="ime","bridge refuses candidate input without changing any document")
bridge.inputComposing=false;bridge.spellcheck(["id":"oversized","words":Array(repeating:"word",count:1001)])
check(bridge.sent.last?["error"] as? String != nil,"bridge rejects oversized request arrays")
var batch:[String:Any]?
LocalSpellingChecker.check(words:Array(many.prefix(26)),language:"en_US"){batch=$0}
let batchDeadline=Date().addingTimeInterval(20)
while batch==nil&&Date()<batchDeadline{RunLoop.current.run(until:Date().addingTimeInterval(0.05))}
let batchItems=batch?["items"] as? [[String:Any]] ?? []
check(batchItems.count==26&&batchItems.filter{$0["suggestionsPending"] as? Bool==true}.count==2,"large typo batches defer suggestion menus beyond the first 24 words")
print("Native spelling checks passed without changing dictionaries or user documents")
