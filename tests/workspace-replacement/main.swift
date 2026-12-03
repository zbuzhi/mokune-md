import Foundation
let root=URL(fileURLWithPath:NSTemporaryDirectory()).appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at:root.appendingPathComponent("archive"),withIntermediateDirectories:true)
defer{try? FileManager.default.removeItem(at:root)}
let directory=WorkspaceDirectory(root:root)
func write(_ path:String,_ raw:String)throws{try Data(raw.utf8).write(to:root.appendingPathComponent(path))}
func read(_ path:String)throws->String{String(decoding:try Data(contentsOf:root.appendingPathComponent(path)),as:UTF8.self)}
func expectFailure(_ action:()throws->Void){do{try action();preconditionFailure("operation must fail")}catch{}}
func issues(_ action:()throws->Void)throws->[WorkspaceReplacementIssue]{
    do{try action();preconditionFailure("operation must fail")}
    catch let error as WorkspaceReplacementError{return error.issues}
}
let diskA="\u{feff}# A\r\nneedle1\n",rawA="\u{feff}# A\r\nneedle1\nunsaved needle2\r\n",diskB="\u{feff}# B\r\nneedle1  \nneedle2\r\n"
try write("a.md",diskA);try write("b.md",diskB);try write("archive/c.md","needle1");try write("skip.txt","needle1")
let opened:[String:WorkspaceReplacement.OpenFile]=[root.appendingPathComponent("a.md").path:.init(id:"a",revision:7,raw:rawA,baseline:Data(diskA.utf8),readOnly:false)]
func plan(_ replacement:String="word$1\n尾")throws->WorkspaceReplacement{try WorkspaceReplacement.prepare(query:"needle(\\d)",replacement:replacement,token:"t",directory:directory,opened:opened,regularExpression:true,include:"*.md",exclude:"archive/")}
let prepared=try plan();precondition(prepared.files.count==2)
let a=prepared.files.first{$0.path=="a.md"}!,b=prepared.files.first{$0.path=="b.md"}!
precondition(a.after=="\u{feff}# A\r\nword1\r\n尾\nunsaved word2\r\n尾\r\n")
precondition(b.after=="\u{feff}# B\r\nword1\r\n尾  \nword2\r\n尾\r\n")
precondition(a.changes.first!.from==4 && a.tabID=="a" && b.tabID==nil)
try prepared.validate([a,b],directory:directory,opened:opened)
let initialB=try read("b.md");precondition(initialB==diskB)
expectFailure{_ = try prepared.selected([])};expectFailure{_ = try prepared.selected(["../bad.md"])}
try write("b.md","external edit");expectFailure{try prepared.validate([a,b],directory:directory,opened:opened)};try write("b.md",diskB)
var changed=opened;changed[root.appendingPathComponent("a.md").path] = .init(id:"a",revision:8,raw:rawA,baseline:Data(diskA.utf8),readOnly:false)
try write("b.md","external edit")
let conflicts=try issues{try prepared.validate([a,b],directory:directory,opened:changed)}
precondition(conflicts.map{$0.path}==["a.md","b.md"] && conflicts.allSatisfy{$0.line==2 && $0.column==1 && $0.canOpen})
try write("b.md",diskB)
print("PASS: changed draft and disk report both document paths and preview locations")
try write("new.md","new file")
try FileManager.default.removeItem(at:b.url)
let scope=try issues{try prepared.validate([b],directory:directory,opened:opened)}
precondition(scope.map{$0.path}==["b.md","new.md"] && !scope[0].canOpen && scope[1].canOpen)
try FileManager.default.removeItem(at:root.appendingPathComponent("new.md"))
try write("b.md",diskB)
print("PASS: scope reports removed and added paths with correct navigation availability")
var readOnly=opened;readOnly[root.appendingPathComponent("a.md").path] = .init(id:"a",revision:7,raw:rawA,baseline:Data(diskA.utf8),readOnly:true)
expectFailure{_ = try WorkspaceReplacement.prepare(query:"needle",replacement:"x",token:"t",directory:directory,opened:readOnly)}
expectFailure{_ = try plan("$9")}
let unchanged=try plan("$&");precondition(unchanged.files.isEmpty)
let zero=try WorkspaceReplacement.prepare(query:"^",replacement:"> ",token:"t",directory:directory,opened:[:],regularExpression:true,include:"b.md")
precondition(zero.files[0].after.hasPrefix("\u{feff}> # B\r\n> needle1"))
let writes=[WorkspaceReplacement.Write(path:"a.md",url:a.url,before:a.disk,after:Data(a.after.utf8)),.init(path:"b.md",url:b.url,before:b.disk,after:Data(b.after.utf8))]
var attempts=0
do{
    try WorkspaceReplacement.write(writes,directory:directory){data,url,baseline in
        attempts+=1
        if attempts==2{throw CocoaError(.fileWriteOutOfSpace)}
        try FileStore.atomicWrite(data,to:url,baseline:baseline)
    }
    preconditionFailure("second write must fail")
}catch WorkspaceReplacementError.writeFailed(_,let issues,let incomplete){
    precondition(issues.map{$0.path}==["b.md"] && !incomplete && attempts==3)
}
let rollbackA=try read("a.md"),rollbackB=try read("b.md");precondition(rollbackA==diskA && rollbackB==diskB)
try WorkspaceReplacement.write([writes[1]],directory:directory)
let afterB=try read("b.md");precondition(afterB==b.after)
var applied=opened;applied[a.url.path] = .init(id:"a",revision:8,raw:a.after,baseline:a.disk,readOnly:false)
let undo=WorkspaceReplacementUndo(root:root,files:[a,b]),undoWrites=try undo.writes(directory:directory,opened:applied)
precondition(undoWrites.count==1)
try WorkspaceReplacement.write(undoWrites,directory:directory)
let undoneB=try read("b.md");precondition(undoneB==diskB)
// Undo after the opened draft was automatically saved restores the old disk baseline.
try write("a.md",a.after);try write("b.md",b.after);applied[a.url.path] = .init(id:"a",revision:8,raw:a.after,baseline:Data(a.after.utf8),readOnly:false)
let savedUndo=try undo.writes(directory:directory,opened:applied);precondition(savedUndo.count==2)
try WorkspaceReplacement.write(savedUndo,directory:directory)
let finalA=try read("a.md"),finalB=try read("b.md");precondition(finalA==diskA && finalB==diskB)
try write("b.md",b.after);applied[a.url.path] = .init(id:"a",revision:9,raw:a.after+"new edit",baseline:a.disk,readOnly:false)
expectFailure{_ = try undo.writes(directory:directory,opened:applied)}
try write("b.md","external newer content");applied[a.url.path]=opened[a.url.path]
expectFailure{_ = try undo.writes(directory:directory,opened:applied)}
// If rollback encounters an unrelated external edit it must leave that edit intact.
try write("a.md",diskA);try write("b.md",diskB);attempts=0
do{
    try WorkspaceReplacement.write(writes,directory:directory){data,url,baseline in
        attempts+=1
        if attempts==2{try write("a.md","external during rollback");throw CocoaError(.fileWriteOutOfSpace)}
        try FileStore.atomicWrite(data,to:url,baseline:baseline)
    }
    preconditionFailure("second write must fail")
}catch WorkspaceReplacementError.writeFailed(_,let issues,let incomplete){
    precondition(issues.map{$0.path}==["b.md","a.md"] && incomplete && attempts==2)
}
let external=try read("a.md");precondition(external=="external during rollback")
print("PASS: full preview, captures/newlines/BOM/mixed EOL, draft overlay, exclusions, zero-width changes, no-ops, stale disk/tab/index, read-only, partial-write rollback, safe undo before/after autosave and external-write protection")
