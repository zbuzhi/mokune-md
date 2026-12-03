import Foundation
let root=URL(fileURLWithPath:NSTemporaryDirectory()).appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at:root.appendingPathComponent("doc"),withIntermediateDirectories:true)
defer{try? FileManager.default.removeItem(at:root)}
let source=root.appendingPathComponent("中文 图(1).png"),document=root.appendingPathComponent("doc/readme.md"),bytes=Data([1,2,3,4]);try bytes.write(to:source)
let first=try ImageImport.copy(source,beside:document),second=try ImageImport.copy(source,beside:document)
precondition(first.reference.contains("%20")&&first.reference.contains("%28"));precondition(first.name != second.name)
let imported=try Data(contentsOf:document.deletingLastPathComponent().appendingPathComponent("assets/"+first.name))
precondition(imported==bytes)
try FileManager.default.createDirectory(at:root.appendingPathComponent("unsafe"),withIntermediateDirectories:true)
try FileManager.default.createSymbolicLink(at:root.appendingPathComponent("unsafe/assets"),withDestinationURL:root)
do{_=try ImageImport.copy(source,beside:root.appendingPathComponent("unsafe/readme.md"));fatalError("symlink must fail")}catch{}
let pasted=try ImageImport.write(bytes,name:"粘贴图片.png",beside:document)
let pastedData=try Data(contentsOf:document.deletingLastPathComponent().appendingPathComponent("assets/"+pasted.name));precondition(pastedData==bytes)
print("PASS: imported image byte identity, Unicode/space/parenthesis paths, collisions and symlink isolation")

let canonical=root.resolvingSymlinksInPath()
let docRoot=document.deletingLastPathComponent()
let chosen=try ImageImport.relink(source,beside:document,scope:canonical)
precondition(chosen.reference.hasPrefix("../") && chosen.reference.contains("%28"))
precondition(LocalImageResolver.resolve(chosen.reference,root:docRoot,allowedRoot:canonical)?.path==source.resolvingSymlinksInPath().path)
let importedRelink=try ImageImport.relink(source,beside:document,scope:docRoot)
precondition(importedRelink.reference.hasPrefix("assets/"))
let missing=LocalImageResolver.lookup("no-file.png",root:docRoot)
if case .failure(.missing)=missing{}else{fatalError("expected missing, got \(missing)")}
let restricted=LocalImageResolver.lookup(chosen.reference,root:docRoot)
if case .failure(.restricted)=restricted{}else{fatalError("expected restricted, got \(restricted)")}
let txt=docRoot.appendingPathComponent("not-an-image.txt");try Data("text".utf8).write(to:txt)
let unsupported=LocalImageResolver.lookup(txt.lastPathComponent,root:docRoot)
if case .failure(.unsupported)=unsupported{}else{fatalError("expected unsupported, got \(unsupported)")}
print("PASS: scoped relinking, asset copy for external picker selections, and distinct lookup errors")

let old=Data("original".utf8),incoming=Data("incoming".utf8),name="计划 100%.pdf"
let original=try ImageImport.write(old,name:name,beside:document,allowAny:true)
let attachment=docRoot.appendingPathComponent(original.reference.removingPercentEncoding!)
let reused=try ImageImport.write(incoming,name:name,beside:document,allowAny:true){existing,safe in
    precondition(existing==name && safe);return .reuse
}
let originalBytes=try Data(contentsOf:attachment)
precondition(reused.reference==original.reference && original.reference.contains("%25") && originalBytes==old)
let kept=try ImageImport.write(incoming,name:name,beside:document,allowAny:true){_,_ in .keepBoth}
let keptBytes=try Data(contentsOf:docRoot.appendingPathComponent(kept.reference.removingPercentEncoding!))
precondition(kept.name != original.name && keptBytes==incoming)
do{_ = try ImageImport.write(incoming,name:name,beside:document,allowAny:true){_,_ in .cancel};fatalError("expected cancellation")}
catch ImageImportError.cancelled{}
print("PASS: duplicate attachment reuse, keep both and cancel never overwrite bytes")
