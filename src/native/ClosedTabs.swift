import Foundation

// Keep metadata only. Text discarded in the close prompt must never reappear.
struct ClosedTab {
    let id=UUID().uuidString
    let url:URL?,name:String,position:ReadingState?,index:Int,pinned:Bool
    init(_ document:DocumentSession,index:Int){url=document.url;name=document.displayName;position=document.position;self.index=index;pinned=document.pinned}
    func restore()throws->DocumentSession {
        let entry=DocumentSession();entry.name=name;entry.position=position;entry.pinned=pinned
        if let url=url {
            let bytes=try Data(contentsOf:url);entry.raw=try FileStore.decode(bytes);entry.baseline=bytes;entry.url=url
        }else{entry.raw=""}
        return entry
    }
}
struct ClosedTabs {
    private(set) var items=[ClosedTab]()
    mutating func record(_ document:DocumentSession,index:Int){
        if let url=document.url{items.removeAll{$0.url==url}}
        items.append(ClosedTab(document,index:index));if items.count>20{items.removeFirst(items.count-20)}
    }
    mutating func remove(_ id:String){items.removeAll{$0.id==id}}
}
