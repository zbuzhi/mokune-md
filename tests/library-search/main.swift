import Foundation
let root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
defer{try? FileManager.default.removeItem(at:root)}
func check(_ ok:Bool,_ message:String){if !ok{fatalError(message)}}
func write(_ path:String,_ text:String)throws{try text.write(to:root.appendingPathComponent(path),atomically:true,encoding:.utf8)}
func session(_ query:String,regex:Bool=false,overrides:[String:String]=[:])throws->WorkspaceSearchPageSession{try WorkspaceSearchPageSession(pattern:WorkspaceSearchPattern(query,regularExpression:regex),rules:WorkspaceSearchRules(),overrides:overrides)}
for i in 0..<1100{try write("doc-\(i).md","alpha \(i)")}
let library=WorkspaceSearchLibrary(directory:WorkspaceDirectory(root:root)),first=try session("alpha")
var collected=[[String:Any]](),pages=0
while true{let page=first.page(library:library,cancelled:{false},progress:{_,_,_ in});collected+=page["items"] as! [[String:Any]];pages+=1;if page["hasMore"] as? Bool != true{break}}
check(collected.count==1100&&pages==6,"all files beyond a directory's 1000 child limit, paged")
let reads=library.diskReads
_ = try session("missing").page(library:library,cancelled:{false},progress:{_,_,_ in})
check(library.diskReads==reads&&library.cacheHits>=1100,"unchanged queries reuse decoded content")
try write("doc-0.md","changed")
let changed=try session("changed").page(library:library,cancelled:{false},progress:{_,_,_ in})
check((changed["items"] as! [[String:Any]]).count==1&&library.diskReads==reads+1,"only changed content reread without watcher lag")
let modifiedDate=(try FileManager.default.attributesOfItem(atPath:root.appendingPathComponent("doc-0.md").path))[.modificationDate] as! Date
let inPlace=try FileHandle(forWritingTo:root.appendingPathComponent("doc-0.md"));try inPlace.write(contentsOf:Data("revised".utf8));try inPlace.close()
try FileManager.default.setAttributes([.modificationDate:modifiedDate],ofItemAtPath:root.appendingPathComponent("doc-0.md").path)
let metadata=try session("revised").page(library:library,cancelled:{false},progress:{_,_,_ in})
check((metadata["items"] as! [[String:Any]]).count==1,"ctime invalidates same-size edits even with preserved modification date")
let dirty=try session("draft",overrides:["doc-1.md":"draft draft"]).page(library:library,cancelled:{false},progress:{_,_,_ in})
check((dirty["items"] as! [[String:Any]]).count==2,"unsaved overrides retained")
try write("same.md",String(repeating:"a ",count:451));library.invalidate()
let same=try session("a",regex:true);var columns=[Int]()
while true{let p=same.page(library:library,cancelled:{false},progress:{_,_,_ in});columns+=(p["items"] as! [[String:Any]]).filter{$0["path"] as? String=="same.md"}.map{$0["column"] as! Int};if p["hasMore"] as? Bool != true{break}}
check(columns==Array(stride(from:1,through:901,by:2)),"same-line page boundaries neither duplicate nor lose matches")
let zero=try session("(?<=a)|^|$",regex:true);var zeroColumns=[Int]()
while true{let p=zero.page(library:library,limit:1,cancelled:{false},progress:{_,_,_ in});zeroColumns+=(p["items"] as! [[String:Any]]).filter{$0["path"] as? String=="same.md"}.map{$0["column"] as! Int};if p["hasMore"] as? Bool != true{break}}
check(zeroColumns==[1]+Array(stride(from:2,through:902,by:2))+[903],"anchors, lookbehind, zero-length continuation")
let stopped=try session("alpha");var calls=0
let stop=stopped.page(library:library,cancelled:{calls+=1;return calls>20},progress:{_,_,_ in})
check(stop["stopped"] as? Bool==true&&stop["hasMore"] as? Bool==true,"stop retains cursor")
var resumed=(stop["items"] as! [[String:Any]]).count
while true{let p=stopped.page(library:library,cancelled:{false},progress:{_,_,_ in});resumed+=(p["items"] as! [[String:Any]]).count;if p["hasMore"] as? Bool != true{break}}
check(resumed==1099,"continue stopped search exactly once")
print("Library search: pagination, cache, disk changes, overrides, regex and stop/resume passed")
let big=root.appendingPathComponent("large-library");try FileManager.default.createDirectory(at:big,withIntermediateDirectories:true)
for i in 0..<10050{try Data().write(to:big.appendingPathComponent("\(i).md"))}
let largeLibrary=WorkspaceSearchLibrary(directory:WorkspaceDirectory(root:big))
check(largeLibrary.index(cancelled:{false},progress:{_ in})?.count==10050,"libraries larger than old 10,000 file limit remain searchable")
let long=String(repeating:"x",count:2*1024*1024+32)+"\nneedle\n"
for i in 0..<11{try long.write(to:big.appendingPathComponent("long-\(i).md"),atomically:true,encoding:.utf8)}
largeLibrary.invalidate()
let aggregate=try session("needle").page(library:largeLibrary,cancelled:{false},progress:{_,_,_ in})
check((aggregate["items"] as! [[String:Any]]).count==11&&aggregate["truncated"] as? Bool==false,"search scans past 20 MB aggregate and 2 MB individual files")
let two=root.appendingPathComponent("small-cache");try FileManager.default.createDirectory(at:two,withIntermediateDirectories:true)
try "a".write(to:two.appendingPathComponent("a.md"),atomically:true,encoding:.utf8);try "b".write(to:two.appendingPathComponent("b.md"),atomically:true,encoding:.utf8)
let tiny=WorkspaceSearchLibrary(directory:WorkspaceDirectory(root:two),cacheBudget:2),a=WorkspaceSearchLibrary.Entry(path:"a.md",name:"a.md"),b=WorkspaceSearchLibrary.Entry(path:"b.md",name:"b.md")
_ = try tiny.text(a,cancelled:{false});_ = try tiny.text(a,cancelled:{false});_ = try tiny.text(b,cancelled:{false});_ = try tiny.text(a,cancelled:{false})
check(tiny.diskReads==3&&tiny.cacheHits==1,"bounded cache evicts least recently used content")
let cancelledIndex=WorkspaceSearchLibrary(directory:WorkspaceDirectory(root:big));var indexingCalls=0
check(cancelledIndex.index(cancelled:{indexingCalls+=1;return indexingCalls>20},progress:{_ in})==nil,"indexing cancels before reading the whole directory")
check(cancelledIndex.index(cancelled:{false},progress:{_ in})?.count==10061,"cancelled indexing can restart without silently omitting files")
try FileManager.default.createSymbolicLink(at:two.appendingPathComponent("external"),withDestinationURL:big)
try FileManager.default.createSymbolicLink(at:two.appendingPathComponent("external.md"),withDestinationURL:big.appendingPathComponent("long-0.md"))
try Data([0xff,0xfe]).write(to:two.appendingPathComponent("broken.md"))
try Data([65,0,66]).write(to:two.appendingPathComponent("binary.md"))
let oversized=two.appendingPathComponent("oversized.md");FileManager.default.createFile(atPath:oversized.path,contents:nil);let handle=try FileHandle(forWritingTo:oversized);try handle.truncate(atOffset:UInt64(20*1024*1024+1));try handle.close()
tiny.invalidate()
check(tiny.index(cancelled:{false},progress:{_ in})?.count==5,"file and directory symlinks are not indexed")
let unreadable=try session("a").page(library:tiny,cancelled:{false},progress:{_,_,_ in})
check(unreadable["skipped"] as? Int==3&&unreadable["truncated"] as? Bool==true,"unreadable, binary and oversized files explicitly mark incomplete results")
try FileManager.default.removeItem(at:two.appendingPathComponent("b.md"));try "new".write(to:two.appendingPathComponent("new.md"),atomically:true,encoding:.utf8);tiny.invalidate()
let new=try session("new").page(library:tiny,cancelled:{false},progress:{_,_,_ in})
check((new["items"] as! [[String:Any]]).count==1,"index invalidation reflects creates and deletes")
try "\u{feff}😀a\r\na\ra\n".write(to:two.appendingPathComponent("unicode.md"),atomically:true,encoding:.utf8);tiny.invalidate()
let unicode=try session("^|$|(?<=😀)",regex:true);var unicodeMatches=[[String:Any]]()
while true{let p=unicode.page(library:tiny,limit:1,cancelled:{false},progress:{_,_,_ in});unicodeMatches+=(p["items"] as! [[String:Any]]).filter{$0["path"] as? String=="unicode.md"};if p["hasMore"] as? Bool != true{break}}
check(unicodeMatches.map{$0["column"] as! Int}==[1,3,4,1,2,1,2,1],"BOM, mixed EOL, lookbehind and surrogate-pair zero matches survive single-result pages")
print("Large library: 10,050 documents, >22 MB aggregate, bounded LRU, cancellation and safety checks passed")

let incremental=WorkspaceSearchLibrary(directory:WorkspaceDirectory(root:two))
_ = incremental.index(cancelled:{false},progress:{_ in});let builds=incremental.indexBuilds
try "fresh".write(to:two.appendingPathComponent("fresh.md"),atomically:true,encoding:.utf8)
incremental.refresh(paths:["fresh.md",".temporary.md","image.png"])
check(incremental.files?.contains{$0.path=="fresh.md"}==true&&incremental.indexBuilds==builds,"file additions update cached index without re-enumerating directories")
try FileManager.default.moveItem(at:two.appendingPathComponent("fresh.md"),to:two.appendingPathComponent("renamed.md"))
incremental.refresh(paths:["fresh.md","renamed.md"])
check(incremental.files?.contains{$0.path=="renamed.md"}==true&&incremental.files?.contains{$0.path=="fresh.md"}==false,"rename removes old metadata and inserts the new path")
try FileManager.default.removeItem(at:two.appendingPathComponent("renamed.md"));incremental.refresh(paths:["renamed.md"])
check(incremental.files?.contains{$0.path=="renamed.md"}==false&&incremental.indexBuilds==builds,"file deletion stays incremental")
let folder=two.appendingPathComponent("folder");try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
incremental.refresh(paths:["folder"]);check(incremental.files==nil,"directory changes request a safe full rebuild")
_ = incremental.index(cancelled:{false},progress:{_ in});incremental.refresh(paths:nil);check(incremental.files==nil,"lost file events request a full rebuild")
print("Incremental index: create, rename, delete, directory and lost-event fallback passed")

let contextPattern=try WorkspaceSearchPattern("匹配😀")
let longLine=String(repeating:"😀",count:250)+" 左侧 "+String(repeating:"甲",count:60)+"匹配😀"+String(repeating:"乙",count:90)+" 右侧 "+String(repeating:"😀",count:500)
let contextMatch=try contextPattern.documentMatches(longLine,limit:1,deadline:Date().addingTimeInterval(3))[0]
let contextPayload=contextMatch.payload(path:"docs/完整路径.md",name:"完整路径.md",unsaved:true)
let excerpt=contextPayload["snippet"] as! NSString,context=contextPayload["context"] as! String
check(excerpt.substring(with:NSRange(location:contextPayload["matchStart"] as! Int,length:contextPayload["matchLength"] as! Int))=="匹配😀","compact highlight offsets are valid UTF-16")
check(context.contains("左侧") && context.contains("右侧") && context.hasPrefix("…") && context.hasSuffix("…") && context.utf16.count<1406 && !context.contains("\u{fffd}"),"bounded wider context keeps both sides and valid emoji")
let shortLine="左侧 匹配😀 右侧"
let shortPayload=try contextPattern.documentMatches(shortLine,limit:1,deadline:Date().addingTimeInterval(3))[0].payload(path:"short.md",name:"short.md",unsaved:false)
check(shortPayload["snippet"] as? String==shortLine&&shortPayload["context"]==nil,"short rows reuse the complete snippet")
print("Match context: short rows, long rows, both sides of the match and UTF-16 highlights passed")
