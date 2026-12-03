import Foundation
func check(_ value:Bool,_ name:String){precondition(value,name);print("PASS: \(name)")}
let a=DocumentSession(id:"a"),b=DocumentSession(id:"b"),c=DocumentSession(id:"c"),d=DocumentSession(id:"d")
a.pinned=true;c.pinned=true
let docs=[a,c,b,d]
check(TabOperations.reordered(docs,ids:["d","c","b","a"])!.map{$0.id}==["c","a","d","b"],"reorder preserves exact membership and fixed tabs remain first")
check(TabOperations.reordered(docs,ids:["a","a","b","d"])==nil && TabOperations.reordered(docs,ids:["a","b"])==nil,"invalid and stale orders never drop or duplicate documents")
check(TabOperations.closing(docs,operation:"others",target:"b",active:"d")==["d"],"close others protects pinned tabs and selected target")
check(TabOperations.closing(docs,operation:"right",target:"a",active:"b")==["d","b"],"close right skips pinned tabs and closes the active tab last")
check(TabOperations.closing(docs,operation:"all",target:nil,active:"b")==["d","b"],"close all excludes pinned tabs")
check(TabOperations.closing(docs,operation:"others",target:"missing",active:"b").isEmpty,"stale context targets cannot close unrelated tabs")
let data=try SessionArchive([a,c,b,d],active:"b").encode(),archive=try SessionArchive.decode(data),restored=archive.restore()
check(restored.map{$0.pinned}==[true,true,false,false] && restored.map{$0.id}==["a","c","b","d"],"pinned state and tab order survive session archives")
var oldObject=try JSONSerialization.jsonObject(with:data) as! [String:Any]
var oldTabs=oldObject["tabs"] as! [[String:Any]]
for index in oldTabs.indices{oldTabs[index].removeValue(forKey:"pinned")};oldObject["tabs"]=oldTabs
let oldArchive=try SessionArchive.decode(JSONSerialization.data(withJSONObject:oldObject))
check(oldArchive.restore().allSatisfy{!$0.pinned},"older session archives without pin metadata still restore")
let json=try JSONSerialization.jsonObject(with:data);check(json is [String:Any],"new archive remains compatible JSON")
