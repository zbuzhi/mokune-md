import Foundation
let root=URL(fileURLWithPath:NSTemporaryDirectory()).appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
defer{try? FileManager.default.removeItem(at:root)}
let url=root.appendingPathComponent("中文.md"),doc=DocumentSession();doc.url=url;doc.raw="discarded text";doc.dirty=true;doc.position=ReadingState(["anchor":8,"head":12,"scroll":240.0,"sourceMode":true])
try Data("\u{feff}latest\r\n".utf8).write(to:url)
var history=ClosedTabs();history.record(doc,index:2)
let restored=try history.items.last!.restore()
precondition(restored.raw=="\u{feff}latest\r\n" && !restored.dirty && restored.id != doc.id)
precondition(restored.position?.anchor==8 && restored.position?.scroll==240 && history.items.last!.index==2)
try Data("new external bytes".utf8).write(to:url)
let fresh=try history.items.last!.restore();precondition(fresh.raw=="new external bytes")
history.record(doc,index:1);precondition(history.items.count==1)
let untitled=DocumentSession();untitled.name="未命名 3.md";untitled.raw="do not restore this";untitled.dirty=true
history.record(untitled,index:0);let blank=try history.items.last!.restore();precondition(blank.raw=="" && blank.url==nil && blank.name==untitled.name)
for i in 0..<25{let doc=DocumentSession();doc.name="tab \(i)";history.record(doc,index:i)}
precondition(history.items.count==20 && history.items.last!.name=="tab 24")
let older=history.items[6]
let latest=history.items.last!
history.remove(older.id)
precondition(history.items.count==19 && history.items.last!.id==latest.id && !history.items.contains{$0.id==older.id})
history.remove("missing-id");precondition(history.items.count==19)
history.remove(latest.id);precondition(history.items.last!.name=="tab 23")
try FileManager.default.removeItem(at:url)
do{_ = try ClosedTab(doc,index:0).restore();preconditionFailure("missing file must fail")}catch{}
print("PASS: closed tab metadata, fresh disk reads, discarded draft exclusion, position, Unicode/BOM/EOL, deduplication, 20-tab bound and missing file")
