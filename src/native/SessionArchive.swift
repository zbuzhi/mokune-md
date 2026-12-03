import Foundation

struct ReadingState: Codable {
    var anchor:Int=0, head:Int=0
    var scroll:Double=0, scrollLeft:Double=0
    var sourceMode:Bool=false, reading:Bool=false
    var payload:[String:Any]{["anchor":anchor,"head":head,"scroll":scroll,"scrollLeft":scrollLeft,"sourceMode":sourceMode,"reading":reading]}
    init(_ body:[String:Any]) {
        anchor=max(0,body["anchor"] as? Int ?? 0);head=max(0,body["head"] as? Int ?? anchor)
        scroll=max(0,body["scroll"] as? Double ?? 0);scrollLeft=max(0,body["scrollLeft"] as? Double ?? 0)
        sourceMode=body["sourceMode"] as? Bool ?? false;reading=body["reading"] as? Bool ?? false
    }
}

struct SessionArchive: Codable {
    struct Tab: Codable {
        var id:String, name:String, path:String?, raw:Data, baseline:Data?, dirty:Bool, position:ReadingState?, pinned:Bool?, modified:Date?
    }
    var version=1
    var checkpoint:Int64?
    var deferredRecovery:Bool?
    var active:String
    var tabs:[Tab]
    struct SnapshotTab {
        let id:String,name:String,path:String?,raw:String?,baseline:Data?
        let dirty:Bool,position:ReadingState?,pinned:Bool,modified:Date?
    }
    static func snapshot(_ documents:[DocumentSession])->[SnapshotTab] {
        documents.filter{!$0.placeholder && !$0.isPreview}.prefix(30).map{entry in
            SnapshotTab(id:entry.id,name:entry.displayName,path:(entry.url ?? entry.missingSessionURL)?.path,
                        raw:entry.raw,baseline:entry.baseline,dirty:entry.dirty,position:entry.position,
                        pinned:entry.pinned,modified:entry.recoveryModified)
        }
    }
    init(_ documents:[DocumentSession],active:String,checkpoint:Int64?=nil,deferredRecovery:Bool=false) {
        self.init(snapshot:Self.snapshot(documents),active:active,checkpoint:checkpoint,deferredRecovery:deferredRecovery)
    }
    init(snapshot:[SnapshotTab],active:String,checkpoint:Int64?=nil,deferredRecovery:Bool=false) {
        self.active=active
        self.checkpoint=checkpoint
        self.deferredRecovery=deferredRecovery ? true : nil
        tabs=snapshot.map{entry in
            Tab(id:entry.id,name:entry.name,path:entry.path,raw:entry.raw.map{Data($0.utf8)} ?? entry.baseline ?? Data(),
                baseline:entry.baseline,dirty:entry.dirty,position:entry.position,pinned:entry.pinned,modified:entry.modified)
        }
    }
    func encode()throws->Data{
        for tab in tabs {
            try FileStore.validateTextStorage(tab.raw)
            if let baseline=tab.baseline { try FileStore.validateTextStorage(baseline) }
        }
        return try JSONEncoder().encode(self)
    }
    static func decode(_ data:Data)throws->SessionArchive {
        let archive=try JSONDecoder().decode(Self.self,from:data)
        guard archive.version==1,archive.tabs.count<=30,Set(archive.tabs.map{$0.id}).count==archive.tabs.count else{throw FileStoreError.invalidEncoding}
        if let checkpoint=archive.checkpoint,checkpoint<=0 || checkpoint>Int64.max/2{throw FileStoreError.invalidEncoding}
        for tab in archive.tabs {_ = try FileStore.decode(tab.raw);if let base=tab.baseline{_ = try FileStore.decode(base)}}
        return archive
    }
    static func newest(_ primary:SessionArchive?,_ backup:SessionArchive?)->SessionArchive? {
        guard let primary else{return backup}
        guard let backup,(backup.checkpoint ?? 0)>(primary.checkpoint ?? 0) else{return primary}
        return backup
    }
    // Disk changes while the app was closed must never overwrite a recovered draft.
    func restore()->[DocumentSession] {
        var paths=Set<String>()
        return tabs.map{tab in
            let entry=DocumentSession(id:tab.id);entry.name=tab.name;entry.raw=String(decoding:tab.raw,as:UTF8.self);entry.baseline=tab.baseline;entry.dirty=tab.dirty;entry.position=tab.position;entry.pinned=tab.pinned ?? false
            if let path=tab.path, path.hasPrefix("/"),paths.insert(URL(fileURLWithPath:path).standardizedFileURL.resolvingSymlinksInPath().path).inserted {
                let url=URL(fileURLWithPath:path)
                if let bytes=try? Data(contentsOf:url),let raw=try? FileStore.decode(bytes) {
                    entry.url=url
                    if !tab.dirty{entry.raw=raw;entry.baseline=bytes}
                }else{
                    entry.missingSessionURL=url
                    entry.dirty=true
                    if entry.baseline==nil && !tab.dirty { entry.baseline=tab.raw }
                }
            }else if tab.path != nil{entry.dirty=true;entry.baseline=nil;entry.restoreNotice="原路径不可用，已保留会话副本，请另存文稿。"}
            entry.recoveryModified=tab.modified
            return entry
        }
    }
}
